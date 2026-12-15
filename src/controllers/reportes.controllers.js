import { pool } from "../db.js";

// Períodos permitidos, en semanas
const SEMANAS_PERMITIDAS = [4, 8, 12];

export const obtenerVentasPorHora = async (req, res) => {
  try {
    // 1. PERÍODO
    const semanas = Number(req.query.semanas || 4);

    if (!SEMANAS_PERMITIDAS.includes(semanas)) {
      return res.status(400).json({ mensaje: "Período inválido" });
    }

    // 2. VENTAS AGRUPADAS POR DÍA DE LA SEMANA Y HORA
    // Se toman semanas COMPLETAS que terminan AYER (sin contar hoy, que está
    // a medias). Así cada día de la semana aparece exactamente la misma
    // cantidad de veces y la suma es justa.
    // ISODOW: 1 = lunes ... 7 = domingo.
    // Solo ventas cobradas: las anuladas no cuentan.
    // Devuelve como máximo 7 x 24 filas.
    const { rows } = await pool.query(
      `SELECT EXTRACT(ISODOW FROM v.fecha)::int AS dia,
              EXTRACT(HOUR FROM v.fecha)::int AS hora,
              COUNT(*)::int AS ventas,
              COALESCE(SUM(v.total), 0)::float AS monto
       FROM ventas v
       WHERE v.estado = 'cobrado'
         AND v.fecha >= CURRENT_DATE - ($1::int * 7)
         AND v.fecha < CURRENT_DATE
       GROUP BY 1, 2
       ORDER BY 1, 2`,
      [semanas],
    );

    // 3. FECHAS DEL PERÍODO (para mostrarlas en el encabezado de la hoja)
    const { rows: periodo } = await pool.query(
      `SELECT (CURRENT_DATE - ($1::int * 7))::text AS desde,
              (CURRENT_DATE - 1)::text AS hasta`,
      [semanas],
    );

    res.json({
      datos: rows,
      desde: periodo[0].desde,
      hasta: periodo[0].hasta,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el reporte" });
  }
};

// =====================================================================
// RENTABILIDAD: top 5 productos del período, con filtros
// =====================================================================

// Valores permitidos. Si llega cualquier otra cosa, se usa el primero.
const PERIODOS = ["mes", "mes-anterior", "anio"];

// Devuelve las fechas "desde" y "hasta" de cada período, ej: "2026-12-01"
const calcularFechas = (periodo) => {
  const hoy = new Date();
  const anio = hoy.getFullYear();
  const mes = hoy.getMonth(); // 0 = enero ... 11 = diciembre

  // Por defecto: este mes (del día 1 hasta hoy)
  let desde = new Date(anio, mes, 1);
  let hasta = hoy;

  if (periodo === "mes-anterior") {
    desde = new Date(anio, mes - 1, 1); // día 1 del mes pasado
    hasta = new Date(anio, mes, 0); // el día "0" de este mes = último día del mes pasado
  }

  if (periodo === "anio") {
    desde = new Date(anio, 0, 1); // 1 de enero
  }

  // "en-CA" da el formato 2026-12-01, que es el que entiende Postgres
  return {
    desde: desde.toLocaleDateString("en-CA"),
    hasta: hasta.toLocaleDateString("en-CA"),
  };
};

export const obtenerRentabilidad = async (req, res) => {
  try {
    // 1. FILTROS QUE LLEGAN EN LA DIRECCIÓN (?periodo=mes&categoria=todas)
    const periodoQuery = String(req.query.periodo || "mes");
    const periodo = PERIODOS.includes(periodoQuery) ? periodoQuery : "mes";

    // La categoría es un número, o null si eligió "todas"
    let categoria = null;
    if (req.query.categoria && req.query.categoria !== "todas") {
      categoria = Number(req.query.categoria);

      if (!Number.isInteger(categoria) || categoria <= 0) {
        return res.status(400).json({ mensaje: "Categoría inválida" });
      }
    }

    const { desde, hasta } = calcularFechas(periodo);

    // 2. DE DÓNDE SALEN LOS DATOS Y QUÉ VENTAS CUENTAN
    // d = detalle_ventas (los renglones de cada venta)
    // v = ventas, p = productos (para saber la categoría)
    // $1 = desde, $2 = hasta, $3 = categoría (null = todas)
    // "< $2::date + 1" incluye TODO el día "hasta".
    const origen = `FROM detalle_ventas d
      JOIN ventas v ON v.id = d.venta_id
      JOIN productos p ON p.id = d.producto_id
      WHERE v.estado = 'cobrado'
        AND v.fecha >= $1::date
        AND v.fecha < $2::date + 1
        AND ($3::int IS NULL OR p.categoria_id = $3)`;

    const valores = [desde, hasta, categoria];

    // 3. TOP 5 PRODUCTOS
    // Una fila por producto, sumando todos sus renglones de venta:
    // - vendido  = lo que se cobró
    // - costo    = lo que costó la mercadería (costo unitario x cantidad)
    // - ganancia = vendido - costo (con esto se ordena)
    // ::float convierte a número (Postgres manda los decimales como texto)

    const { rows: productos } = await pool.query(
      `SELECT d.producto_id AS "productoId",
              d.nombre_producto AS nombre,
              SUM(d.cantidad)::int AS unidades,
              SUM(d.subtotal)::float AS vendido,
              SUM(d.precio_costo_unitario * d.cantidad)::float AS costo,
              SUM(d.subtotal - d.precio_costo_unitario * d.cantidad)::float AS ganancia
       ${origen}
       GROUP BY d.producto_id, d.nombre_producto
       ORDER BY ganancia DESC
       LIMIT 5`,
      valores,
    );

    // 4. TOTALES DEL PERÍODO (de todos los productos, no solo del top 5)
    const { rows: totales } = await pool.query(
      `SELECT COALESCE(SUM(d.subtotal), 0)::float AS "totalVendido",
              COALESCE(SUM(d.precio_costo_unitario * d.cantidad), 0)::float AS "totalCosto"
       ${origen}`,
      valores,
    );

    // 5. RESPUESTA
    res.json({
      productos,
      totalVendido: totales[0].totalVendido,
      totalCosto: totales[0].totalCosto,
      desde,
      hasta,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener la rentabilidad" });
  }
};