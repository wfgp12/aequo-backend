import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { aFecha } from '../tarjetas/fechas.js';
import { ClasificacionFlujo, MetodoPago, TipoTransaccion } from '../transacciones/transaccion.enums.js';
import { Transaccion, type TransaccionDocument } from '../transacciones/transaccion.schema.js';
import { TipoInteres } from './deuda.enums.js';
import { Deuda, type DeudaDocument, INTERCALACION_ACREEDOR } from './deuda.schema.js';
import type { AbonoRegistradoRespuestaDto, AbonoRespuestaDto, ListaAbonosRespuestaDto } from './dto/abono-respuesta.dto.js';
import type {
  DeudaListadaRespuestaDto,
  DeudaRespuestaDto,
  ListaDeudasRespuestaDto,
  PrestamoRegistradoRespuestaDto,
  PrestamoRespuestaDto,
} from './dto/deuda-respuesta.dto.js';
import { DESCRIPCION_ABONO, type RegistrarAbonoDto } from './dto/registrar-abono.dto.js';
import { DESCRIPCION_PRESTAMO, type RegistrarPrestamoDto } from './dto/registrar-prestamo.dto.js';
import { conCodigo } from '../common/errores.catalogo.js';
import { diaEnZona } from '../common/zona-horaria.js';
import { calcularSaldoDeuda, type MovimientoDeDeuda } from './saldo-deuda.js';

const MENSAJES = {
  deudaNoEncontrada: 'Deuda no encontrada',
  prestamoNoEncontrado: 'Préstamo no encontrado',
  otroInteres: 'Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo',
  registroSimultaneo: 'Ya se está registrando un préstamo de esa persona: vuelve a intentarlo',
  conAbonos: 'No puedes eliminar un préstamo de una deuda con abonos',
  abonoNoEncontrado: 'Abono no encontrado',
  abonoExcedeSaldo: 'El abono supera el saldo de la deuda',
  deudaSaldada: 'La deuda ya está saldada',
  deudaActivaExistente: 'Ya tienes otra deuda activa con esa persona: no se puede reabrir esta',
};

/** Cuántas unidades de decisión caben en un peso: el saldo se compara en millonésimas de peso (6.2.4, D1). */
const UNIDADES_POR_PESO = 1e6;
/** Medio peso: lo que la pantalla muestra como $0 al redondear al peso (6.2.1, D1), en esas unidades. */
const TOLERANCIA_SALDO = 0.5 * UNIDADES_POR_PESO;
/**
 * Saldo en millonésimas de peso, solo para decidir: absorbe el ruido de la coma flotante (garantizado hasta mil millones
 * de pesos). Lo que devuelve la API sigue sin redondear (RNF-11).
 */
const paraDecidir = (saldo: number) => Math.round(saldo * UNIDADES_POR_PESO);
/** Saldo que se da por pagado: menor que medio peso (un saldo de −0,5 a 0,5 sin incluir 0,5, tras un abono válido). */
const estaPagado = (saldo: number) => paraDecidir(saldo) < TOLERANCIA_SALDO;
/**
 * Abono que se pasa del saldo: lo deja por debajo de −0,5. El −0,5 exacto se acepta y salda (6.2.4, regla A): así una
 * deuda con saldo `x,5` se cierra con pesos enteros.
 */
const excedeElSaldo = (saldo: number) => paraDecidir(saldo) < -TOLERANCIA_SALDO;

/** Tope de reinicios de un préstamo que encuentra su deuda saldada o eliminada en su turno: cada uno exige que otra petición avance. */
const MAX_INTENTOS_PRESTAMO = 5;

/** La fila de una deuda se identifica por su id canónico: la ruta admite el id en mayúsculas. */
const claveDeFila = (deudaId: string) => new Types.ObjectId(deudaId).toString();

const esClaveDuplicada = (error: unknown) => (error as { code?: number })?.code === 11000;

function aDeudaRespuesta(deuda: DeudaDocument): DeudaRespuestaDto {
  return {
    id: deuda.id,
    acreedor: deuda.acreedor,
    tipoInteres: deuda.tipoInteres,
    valorInteres: deuda.valorInteres,
    saldada: deuda.saldada,
    creadaEn: deuda.createdAt.toISOString(),
  };
}

function aPrestamoRespuesta(prestamo: TransaccionDocument): PrestamoRespuestaDto {
  return {
    id: prestamo.id,
    monto: prestamo.monto,
    fecha: prestamo.fecha.toISOString().slice(0, 10),
    descripcion: prestamo.descripcion,
    creadaEn: prestamo.createdAt.toISOString(),
  };
}

/** Un abono tiene las mismas propiedades que un préstamo. */
const aAbonoRespuesta: (abono: TransaccionDocument) => AbonoRespuestaDto = aPrestamoRespuesta;

/** Separa los préstamos de los abonos entre los movimientos de una deuda. */
function separar(movimientos: TransaccionDocument[]) {
  const deClase = (clase: ClasificacionFlujo) => movimientos.filter((m) => m.clasificacionFlujo === clase);
  return { prestamos: deClase(ClasificacionFlujo.DINERO_RECIBIDO), abonos: deClase(ClasificacionFlujo.ABONO_DEUDA) };
}

/** Prestado, intereses, abonado y saldo de la deuda al día `hoy` con esos movimientos. */
function cifrasDe(
  { tipoInteres, valorInteres }: DeudaDocument,
  prestamos: MovimientoDeDeuda[],
  abonos: MovimientoDeDeuda[],
  hoy: string,
) {
  return calcularSaldoDeuda({ tipoInteres, valorInteres, prestamos, abonos }, hoy);
}

/** La deuda con sus préstamos y sus cifras al día `hoy`, tomando de `movimientos` solo los suyos. */
function aDeudaListada(
  deuda: DeudaDocument,
  movimientos: TransaccionDocument[],
  hoy: string,
): DeudaListadaRespuestaDto {
  const { prestamos, abonos } = separar(movimientos.filter((movimiento) => String(movimiento.deudaId) === deuda.id));
  return {
    ...aDeudaRespuesta(deuda),
    ...cifrasDe(deuda, prestamos, abonos, hoy),
    prestamos: prestamos.map(aPrestamoRespuesta),
  };
}

/** Una deuda tiene un solo interés: si el préstamo indica alguno, debe ser el mismo (lo omitido es sin interés y 0). */
function exigirMismoInteres(deuda: DeudaDocument, { tipoInteres, valorInteres }: RegistrarPrestamoDto): void {
  if (tipoInteres === undefined && valorInteres === undefined) return;
  const mismo =
    deuda.tipoInteres === (tipoInteres ?? TipoInteres.SIN_INTERES) && deuda.valorInteres === (valorInteres ?? 0);
  if (!mismo) throw conCodigo('DEUDA_INTERES_DISTINTO', new ConflictException(MENSAJES.otroInteres));
}

/**
 * Deudas, préstamos recibidos y abonos (RF-34 a RF-38). Un préstamo **es** una transacción de ingreso `DINERO_RECIBIDO`
 * con `deudaId` (ADR-014): no es ingreso propio y la deuda no guarda montos. La atomicidad entre la deuda y su
 * transacción es por compensación, como en los avances: si falla la segunda escritura se deshace la primera, salvo
 * que la deuda nueva ya tenga el préstamo de otra petición. Un abono también es una transacción (`ABONO_DEUDA`) y la
 * deuda solo guarda `saldada`: se marca al abonar y se reabre al eliminar el abono, con la misma compensación.
 * ponytail: las escrituras sobre una misma deuda van en una fila en memoria, que solo protege con un único proceso; un
 * corte entre las dos escrituras o varias instancias piden transacciones de MongoDB. Los abonos pasan por la
 * misma fila.
 */
@Injectable()
export class DeudasService {
  /** Última tarea en la fila de cada deuda (por id). */
  private readonly filas = new Map<string, Promise<unknown>>();

  constructor(
    @InjectModel(Deuda.name) private readonly deudas: Model<Deuda>,
    @InjectModel(Transaccion.name) private readonly transacciones: Model<Transaccion>,
  ) {}

  /** Suma el préstamo a la deuda activa de ese acreedor o, si no hay, la crea (una saldada no recibe montos). */
  async registrarPrestamo(usuarioId: string, dto: RegistrarPrestamoDto): Promise<PrestamoRegistradoRespuestaDto> {
    const usuario = new Types.ObjectId(usuarioId);
    for (let intento = 0; intento < MAX_INTENTOS_PRESTAMO; intento++) {
      const registrado = await this.intentarPrestamo(usuario, dto, intento > 0);
      if (registrado) return registrado;
    }
    throw conCodigo('DEUDA_REGISTRO_SIMULTANEO', new ConflictException(MENSAJES.registroSimultaneo));
  }

  /**
   * Un intento de registrar el préstamo; `null` si debe repetirse la búsqueda desde cero (la deuda se saldó o la
   * eliminaron mientras esperaba su turno, o, en un reintento, otro préstamo abrió antes la deuda nueva).
   */
  private async intentarPrestamo(
    usuario: Types.ObjectId,
    dto: RegistrarPrestamoDto,
    esReintento: boolean,
  ): Promise<PrestamoRegistradoRespuestaDto | null> {
    const existente = await this.deudas
      .findOne({ usuarioId: usuario, acreedor: dto.acreedor, saldada: false })
      .collation(INTERCALACION_ACREEDOR);
    // La deuda nueva no hace fila: dos creaciones simultáneas las frena el índice único (409).
    if (!existente) {
      const nueva = await this.crearDeuda(usuario, dto);
      if (nueva) return this.guardarPrestamo(nueva, dto, true);
      // En un reintento el préstamo ya perdió su deuda por un cruce: se busca la que abrió el otro.
      if (esReintento) return null;
      throw conCodigo('DEUDA_REGISTRO_SIMULTANEO', new ConflictException(MENSAJES.registroSimultaneo));
    }
    // La deuda se vuelve a leer en el turno: el interés se compara con ella tal como está entonces (6.2.4, D3).
    return this.enFila(existente.id, async () => {
      const deuda = await this.deudas.findOne({ _id: existente._id, usuarioId: usuario });
      if (!deuda || deuda.saldada) return null;
      exigirMismoInteres(deuda, dto);
      return this.guardarPrestamo(deuda, dto, false);
    });
  }

  /** Guarda la transacción del préstamo; si falla y la deuda se acababa de crear, intenta deshacerla. */
  private async guardarPrestamo(
    deuda: DeudaDocument,
    dto: RegistrarPrestamoDto,
    deudaCreada: boolean,
  ): Promise<PrestamoRegistradoRespuestaDto> {
    try {
      const prestamo = await this.transacciones.create({
        usuarioId: deuda.usuarioId,
        tipo: TipoTransaccion.INGRESO,
        monto: dto.monto,
        fecha: aFecha(dto.fecha),
        metodoPago: MetodoPago.EFECTIVO,
        descripcion: dto.descripcion ?? DESCRIPCION_PRESTAMO,
        clasificacionFlujo: ClasificacionFlujo.DINERO_RECIBIDO,
        deudaId: deuda._id,
      });
      return { deudaCreada, deuda: aDeudaRespuesta(deuda), prestamo: aPrestamoRespuesta(prestamo) };
    } catch (error) {
      if (deudaCreada) await this.deshacerDeudaNueva(deuda);
      throw error;
    }
  }

  /**
   * Borra la deuda solo si quedó sin préstamos: otra petición pudo encontrarla y guardar el suyo. Va en la fila de la
   * deuda, así espera a las que ya están guardando, y las que lleguen después ven que no existe y empiezan de nuevo.
   */
  private deshacerDeudaNueva({ id, _id, usuarioId }: DeudaDocument): Promise<void> {
    return this.enFila(id, async () => {
      if (!(await this.transacciones.exists({ usuarioId, deudaId: _id }))) await this.deudas.deleteOne({ _id });
    });
  }

  /**
   * Todas las deudas del usuario (por acreedor; a igual nombre, la más nueva primero) con sus préstamos y sus cifras a
   * hoy en la zona dada. El total adeudado suma solo saldos positivos: lo que está a favor no tapa otras deudas.
   */
  async listar(usuarioId: string, zona: string): Promise<ListaDeudasRespuestaDto> {
    const usuario = new Types.ObjectId(usuarioId);
    const deudas = await this.deudas
      .find({ usuarioId: usuario })
      .sort({ acreedor: 1, createdAt: -1, _id: -1 })
      .collation(INTERCALACION_ACREEDOR);
    const movimientos = await this.transacciones
      .find({
        usuarioId: usuario,
        deudaId: { $in: deudas.map((deuda) => deuda._id) },
        clasificacionFlujo: { $in: [ClasificacionFlujo.DINERO_RECIBIDO, ClasificacionFlujo.ABONO_DEUDA] },
      })
      .sort({ fecha: -1, createdAt: -1, _id: -1 });
    const hoy = diaEnZona(new Date(), zona);
    const items = deudas.map((deuda) => aDeudaListada(deuda, movimientos, hoy));
    return { totalAdeudado: items.reduce((total, { saldo }) => total + Math.max(saldo, 0), 0), items };
  }

  /** Deshace un préstamo mal registrado. Si era el único, se va también la deuda. Con abonos no se elimina ninguno (409). */
  eliminarPrestamo(usuarioId: string, deudaId: string, prestamoId: string): Promise<void> {
    return this.enFila(claveDeFila(deudaId), () => this.eliminarEnTurno(usuarioId, deudaId, prestamoId));
  }

  private async eliminarEnTurno(usuarioId: string, deudaId: string, prestamoId: string): Promise<void> {
    const deuda = await this.deudaPropia(usuarioId, deudaId);
    const deLaDeuda = { usuarioId: deuda.usuarioId, deudaId: deuda._id };
    const prestamos = { ...deLaDeuda, clasificacionFlujo: ClasificacionFlujo.DINERO_RECIBIDO };
    const prestamo = await this.transacciones.findOne({ _id: new Types.ObjectId(prestamoId), ...prestamos });
    if (!prestamo) throw conCodigo('PRESTAMO_NO_ENCONTRADO', new NotFoundException(MENSAJES.prestamoNoEncontrado));

    await this.exigirSinAbonos(deLaDeuda);
    const esElUnico = (await this.transacciones.countDocuments(prestamos)) === 1;

    await this.transacciones.deleteOne({ _id: prestamo._id });
    if (!esElUnico) return;
    try {
      await this.deudas.deleteOne({ _id: deuda._id });
    } catch (error) {
      // Se recrea con el mismo _id: la deuda no puede quedar sin su préstamo.
      await this.transacciones.create(prestamo.toObject());
      throw error;
    }
  }

  /**
   * Registra un abono a la deuda: una transacción `EGRESO` `ABONO_DEUDA`. Con el saldo de 6.1.3 (a hoy en la zona dada)
   * rechaza abonar a una deuda ya pagada o pasarse del saldo, y marca la deuda `saldada` si el abono la deja pagada.
   */
  registrarAbono(
    usuarioId: string,
    deudaId: string,
    dto: RegistrarAbonoDto,
    zona: string,
  ): Promise<AbonoRegistradoRespuestaDto> {
    return this.enFila(claveDeFila(deudaId), () => this.abonarEnTurno(usuarioId, deudaId, dto, zona));
  }

  private async abonarEnTurno(
    usuarioId: string,
    deudaId: string,
    dto: RegistrarAbonoDto,
    zona: string,
  ): Promise<AbonoRegistradoRespuestaDto> {
    const deuda = await this.deudaPropia(usuarioId, deudaId);
    const { prestamos, abonos } = separar(await this.movimientosDe(deuda));
    const hoy = diaEnZona(new Date(), zona);
    if (deuda.saldada || estaPagado(cifrasDe(deuda, prestamos, abonos, hoy).saldo))
      throw conCodigo('DEUDA_SALDADA', new ConflictException(MENSAJES.deudaSaldada));

    const cifras = cifrasDe(deuda, prestamos, [...abonos, { monto: dto.monto, fecha: aFecha(dto.fecha) }], hoy);
    if (excedeElSaldo(cifras.saldo))
      throw conCodigo('ABONO_EXCEDE_SALDO', new ConflictException(MENSAJES.abonoExcedeSaldo));

    const abono = await this.transacciones.create({
      usuarioId: deuda.usuarioId,
      tipo: TipoTransaccion.EGRESO,
      monto: dto.monto,
      fecha: aFecha(dto.fecha),
      metodoPago: MetodoPago.EFECTIVO,
      descripcion: dto.descripcion ?? DESCRIPCION_ABONO,
      clasificacionFlujo: ClasificacionFlujo.ABONO_DEUDA,
      deudaId: deuda._id,
    });
    const saldada = estaPagado(cifras.saldo);
    if (saldada) await this.marcarSaldada(deuda, abono);
    return { abono: aAbonoRespuesta(abono), deuda: { ...aDeudaRespuesta(deuda), saldada, ...cifras } };
  }

  /** Marca la deuda saldada; si falla, deshace el abono para que el estado y la respuesta coincidan. */
  private async marcarSaldada(deuda: DeudaDocument, abono: TransaccionDocument): Promise<void> {
    try {
      await this.deudas.updateOne({ _id: deuda._id }, { saldada: true });
    } catch (error) {
      await this.transacciones.deleteOne({ _id: abono._id });
      throw error;
    }
  }

  /** Los abonos de una deuda propia, del más reciente al más antiguo. */
  async listarAbonos(usuarioId: string, deudaId: string): Promise<ListaAbonosRespuestaDto> {
    const deuda = await this.deudaPropia(usuarioId, deudaId);
    const abonos = await this.transacciones
      .find({ usuarioId: deuda.usuarioId, deudaId: deuda._id, clasificacionFlujo: ClasificacionFlujo.ABONO_DEUDA })
      .sort({ fecha: -1, createdAt: -1, _id: -1 });
    return { items: abonos.map(aAbonoRespuesta) };
  }

  /** Deshace un abono mal registrado. Si había saldado la deuda y el saldo vuelve a ser de medio peso o más, la reabre. */
  eliminarAbono(usuarioId: string, deudaId: string, abonoId: string, zona: string): Promise<void> {
    return this.enFila(claveDeFila(deudaId), () => this.eliminarAbonoEnTurno(usuarioId, deudaId, abonoId, zona));
  }

  private async eliminarAbonoEnTurno(usuarioId: string, deudaId: string, abonoId: string, zona: string): Promise<void> {
    const deuda = await this.deudaPropia(usuarioId, deudaId);
    const abono = await this.transacciones.findOne({
      _id: new Types.ObjectId(abonoId),
      usuarioId: deuda.usuarioId,
      deudaId: deuda._id,
      clasificacionFlujo: ClasificacionFlujo.ABONO_DEUDA,
    });
    if (!abono) throw conCodigo('ABONO_NO_ENCONTRADO', new NotFoundException(MENSAJES.abonoNoEncontrado));

    const reabre = deuda.saldada && !estaPagado(await this.saldoSinAbono(deuda, abono, zona));
    // La deuda se reabre primero: si ya hay otra activa con esa persona, el índice único lo impide y no se borra nada.
    if (reabre) await this.reabrir(deuda);
    try {
      await this.transacciones.deleteOne({ _id: abono._id });
    } catch (error) {
      if (reabre) await this.deudas.updateOne({ _id: deuda._id }, { saldada: true });
      throw error;
    }
  }

  private async saldoSinAbono(deuda: DeudaDocument, abono: TransaccionDocument, zona: string): Promise<number> {
    const { prestamos, abonos } = separar(await this.movimientosDe(deuda));
    const restantes = abonos.filter(({ id }) => id !== abono.id);
    return cifrasDe(deuda, prestamos, restantes, diaEnZona(new Date(), zona)).saldo;
  }

  private async reabrir(deuda: DeudaDocument): Promise<void> {
    try {
      await this.deudas.updateOne({ _id: deuda._id }, { saldada: false });
    } catch (error) {
      if (esClaveDuplicada(error))
        throw conCodigo('DEUDA_ACTIVA_EXISTENTE', new ConflictException(MENSAJES.deudaActivaExistente));
      throw error;
    }
  }

  /** La deuda si es del usuario; si no existe o es de otro, 404 sin distinguirlo. */
  private async deudaPropia(usuarioId: string, deudaId: string): Promise<DeudaDocument> {
    const deuda = await this.deudas.findOne({
      _id: new Types.ObjectId(deudaId),
      usuarioId: new Types.ObjectId(usuarioId),
    });
    if (!deuda) throw conCodigo('DEUDA_NO_ENCONTRADA', new NotFoundException(MENSAJES.deudaNoEncontrada));
    return deuda;
  }

  /** Los préstamos y los abonos de la deuda. */
  private async movimientosDe(deuda: DeudaDocument): Promise<TransaccionDocument[]> {
    return await this.transacciones.find({
      usuarioId: deuda.usuarioId,
      deudaId: deuda._id,
      clasificacionFlujo: { $in: [ClasificacionFlujo.DINERO_RECIBIDO, ClasificacionFlujo.ABONO_DEUDA] },
    });
  }

  /** Ejecuta la tarea cuando terminen las anteriores de esa deuda (fallen o no) y libera la fila al vaciarse. */
  private enFila<T>(deudaId: string, tarea: () => Promise<T>): Promise<T> {
    const turno = (this.filas.get(deudaId) ?? Promise.resolve()).then(tarea);
    const fin: Promise<void> = turno
      .catch(() => undefined)
      .then(() => {
        if (this.filas.get(deudaId) === fin) this.filas.delete(deudaId);
      });
    this.filas.set(deudaId, fin);
    return turno;
  }

  private async exigirSinAbonos(deLaDeuda: { usuarioId: Types.ObjectId; deudaId: Types.ObjectId }): Promise<void> {
    const abono = await this.transacciones.exists({ ...deLaDeuda, clasificacionFlujo: ClasificacionFlujo.ABONO_DEUDA });
    if (abono) throw conCodigo('DEUDA_CON_ABONOS', new ConflictException(MENSAJES.conAbonos));
  }

  /** El índice único de la deuda activa frena las carreras: su error de clave duplicada (11000) devuelve `null`. */
  private async crearDeuda(
    usuarioId: Types.ObjectId,
    { acreedor, tipoInteres, valorInteres }: RegistrarPrestamoDto,
  ): Promise<DeudaDocument | null> {
    try {
      return await this.deudas.create({ usuarioId, acreedor, tipoInteres, valorInteres });
    } catch (error) {
      if (esClaveDuplicada(error)) return null;
      throw error;
    }
  }
}
