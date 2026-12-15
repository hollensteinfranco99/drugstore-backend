import { pool } from "../db.js";

// =====================================================================
// RESUMEN: las 3 tarjetas de arriba
// =====================================================================
export const obtenerResumen = async (req, res) => {
  try {
    // 1. VENTAS DE HOY (solo cobradas, las anuladas no cuentan)
    const { rows: hoy } = await pool.query(
      `SELECT COALESCE(SUM(total), 0)::float AS total
       FROM ventas
       WHERE estado = 'cobrado'
         AND fecha >= CURRENT_DATE
         AND fecha < CURRENT_DATE + 1`,
    );

    // 2. VENTAS DEL MISMO DÍA DE LA SEMANA PASADA (para comparar)
    const { rows: semanaPasada } = await pool.query(
      `SELECT COALESCE(SUM(total), 0)::float AS total
       FROM ventas
       WHERE estado = 'cobrado'
         AND fecha >= CURRENT_DATE - 7
         AND fecha < CURRENT_DATE - 6`,
    );

    // 3. PRODUCTOS CON STOCK BAJO
    const { rows: stockBajo } = await pool.query(
      `SELECT nombre
       FROM productos
       WHERE eliminado = false
         AND stock <= stock_minimo
       ORDER BY nombre`,
    );

    // 4. VALOR DEL INVENTARIO (stock x precio de costo)
    const { rows: inventario } = await pool.query(
      `SELECT COALESCE(SUM(stock * precio_costo), 0)::float AS valor
       FROM productos
       WHERE eliminado = false`,
    );

    // 5. PORCENTAJE VS SEMANA PASADA
    // Si la semana pasada no hubo ventas no se puede calcular (sería dividir por 0)
    const ventasHoy = hoy[0].total;
    const ventasAntes = semanaPasada[0].total;

    let variacion = null;
    if (ventasAntes > 0) {
      variacion = Math.round(((ventasHoy - ventasAntes) / ventasAntes) * 100);
    }

    // 6. RESPUESTA
    // De los productos con stock bajo mandamos la cantidad y solo 2 nombres
    res.json({
      ventasHoy,
      variacion,
      stockBajoCantidad: stockBajo.length,
      stockBajoNombres: stockBajo.slice(0, 2).map((p) => p.nombre),
      valorInventario: inventario[0].valor,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el resumen" });
  }
};

// =====================================================================
// VENTAS DE LOS ÚLTIMOS 7 DÍAS (gráfico de barras)
// =====================================================================
export const obtenerVentasSemana = async (req, res) => {
  try {
    // 1. TOTAL VENDIDO POR DÍA
    // Los días sin ventas NO aparecen en esta consulta (se completan abajo)
    const { rows } = await pool.query(
      `SELECT fecha::date::text AS fecha,
              SUM(total)::float AS ventas
       FROM ventas
       WHERE estado = 'cobrado'
         AND fecha >= CURRENT_DATE - 6
         AND fecha < CURRENT_DATE + 1
       GROUP BY 1
       ORDER BY 1`,
    );

    // 2. ARMAMOS LOS 7 DÍAS, del más viejo a hoy
    // Si un día no tuvo ventas, queda en 0
    const dias = [];
    for (let i = 6; i >= 0; i--) {
      const fecha = new Date();
      fecha.setDate(fecha.getDate() - i);
      const texto = fecha.toLocaleDateString("en-CA"); // ej: 2026-12-02

      const encontrado = rows.find((fila) => fila.fecha === texto);

      dias.push({
        fecha: texto,
        ventas: encontrado ? encontrado.ventas : 0,
      });
    }

    res.json(dias);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener las ventas de la semana" });
  }
};

// =====================================================================
// VENTAS POR CATEGORÍA (últimos 7 días)
// =====================================================================
export const obtenerVentasPorCategoria = async (req, res) => {
  try {
    // d = detalle_ventas, v = ventas, p = productos, c = categorias
    // Sumamos el subtotal de cada renglón y lo agrupamos por categoría
    const { rows } = await pool.query(
      `SELECT c.descripcion AS nombre,
              SUM(d.subtotal)::float AS total
       FROM detalle_ventas d
       JOIN ventas v ON v.id = d.venta_id
       JOIN productos p ON p.id = d.producto_id
       JOIN categorias c ON c.id = p.categoria_id
       WHERE v.estado = 'cobrado'
         AND v.fecha >= CURRENT_DATE - 6
         AND v.fecha < CURRENT_DATE + 1
       GROUP BY c.descripcion
       ORDER BY total DESC`,
    );

    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener las ventas por categoría" });
  }
};

// =====================================================================
// FORMA DE PAGO (hoy)
// =====================================================================
export const obtenerFormaPago = async (req, res) => {
  try {
    // Una fila por forma de pago (puede venir una sola si hoy no hubo la otra)
    const { rows } = await pool.query(
      `SELECT forma_pago,
              SUM(total)::float AS total
       FROM ventas
       WHERE estado = 'cobrado'
         AND fecha >= CURRENT_DATE
         AND fecha < CURRENT_DATE + 1
       GROUP BY forma_pago`,
    );

    // Empezamos las dos en 0 y completamos con lo que haya
    let efectivo = 0;
    let transferencia = 0;

    for (const fila of rows) {
      if (fila.forma_pago === "efectivo") efectivo = fila.total;
      if (fila.forma_pago === "transferencia") transferencia = fila.total;
    }

    res.json({ efectivo, transferencia });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener la forma de pago" });
  }
};

// =====================================================================
// TOP 5 PRODUCTOS MÁS RENTABLES (últimos 30 días)
// =====================================================================
export const obtenerTopProductos = async (req, res) => {
  try {
    // ganancia = lo que se cobró - lo que costó la mercadería
    // (d = detalle_ventas, v = ventas)
    const { rows } = await pool.query(
      `SELECT d.producto_id AS "productoId",
              MAX(d.nombre_producto) AS nombre,
              SUM(d.subtotal - d.precio_costo_unitario * d.cantidad)::float AS ganancia
       FROM detalle_ventas d
       JOIN ventas v ON v.id = d.venta_id
       WHERE v.estado = 'cobrado'
         AND v.fecha >= CURRENT_DATE - 29
         AND v.fecha < CURRENT_DATE + 1
       GROUP BY d.producto_id
       ORDER BY ganancia DESC
       LIMIT 5`,
    );

    res.json(rows); // [{ productoId: 3, nombre: "Coca-Cola 500ml", ganancia: 42000 }, ...]
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el top de productos" });
  }
};