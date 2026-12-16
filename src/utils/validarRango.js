const MAX_DIAS = 90;

// Vacío también vale (= "no eligió fecha")
const esFecha = (fecha) => fecha === "" || !isNaN(new Date(fecha));

// Devuelve { error } si el rango no sirve, o { fechaDesde, fechaHasta } si está bien
export const validarRango = (desde, hasta) => {
  if (!esFecha(desde) || !esFecha(hasta)) {
    return { error: "Fecha inválida" };
  }

  // Si falta una fecha usamos la otra; si faltan las dos, usamos hoy
  const hoy = new Date().toLocaleDateString("en-CA"); // "2026-11-30"
  const fechaDesde = desde || hasta || hoy;
  const fechaHasta = hasta || desde || hoy;

  if (fechaDesde > fechaHasta) {
    return { error: "'Desde' no puede ser posterior a 'Hasta'" };
  }

  // El máximo permitido es "desde" + 90 días
  const maximo = new Date(fechaDesde);
  maximo.setUTCDate(maximo.getUTCDate() + MAX_DIAS);

  if (new Date(fechaHasta) > maximo) {
    return { error: `El rango máximo es de ${MAX_DIAS} días` };
  }

  return { fechaDesde, fechaHasta };
};