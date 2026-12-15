import { pool } from "../db.js";

// Valores permitidos en los filtros de tipo select
const PAGOS = ["todos", "efectivo", "transferencia"];
const ESTADOS = ["todos", "cobrado", "anulada"]; // "anulada" como en tu CHECK

// Cantidad máxima de días que puede abarcar el rango de fechas
const MAX_DIAS = 90;

// Dice si el texto es una fecha. Vacío también vale (= "no eligió fecha")
const fechaValida = (fecha) => {
  if (fecha === "") return true;
  return !isNaN(new Date(fecha));
};
// Valida que el id de la URL sea un número entero positivo.
const idValido = (id) => /^\d+$/.test(id) && Number(id) <= 2147483647;

const validarBody = (body) => {
  const formaPago = body?.formaPago;
  const items = body?.items;

  // 1. formaPago tiene que ser "efectivo" o "transferencia"
  if (formaPago !== "efectivo" && formaPago !== "transferencia") {
    return { error: "tipo de pago invalido" };
  }
  // 2. items tiene que ser un array y no estar vacío
  if (!Array.isArray(items) || items.length === 0) {
    return { error: "items invalido" };
  }
  // 3. recorrer items con un for: cada productoId y cantidad
  //    tienen que ser enteros positivos (Number.isInteger)
  // 4. dentro del mismo for, detectar productoId repetidos
  const idsVistos = new Set();

  for (const item of items) {
    if (
      !Number.isInteger(item?.productoId) ||
      item.productoId <= 0 ||
      !Number.isInteger(item?.cantidad) ||
      item.cantidad <= 0
    ) {
      return { error: "Hay items invalidos" };
    }
    if (idsVistos.has(item.productoId)) {
      return { error: "Hay items repetidos" };
    }
    idsVistos.add(item.productoId);
  }
  //    (el truco del indexOf que usamos en favoritos)

  return { datos: { formaPago, items } };
};

export const obtenerVentas = async (req, res) => {
  try {
    // 1. PÁGINA Y CANTIDAD DE FILAS
    const pagina = Math.max(parseInt(req.query.pagina) || 1, 1);
    const limite = Math.min(Math.max(parseInt(req.query.limite) || 10, 1), 50);
    const offset = (pagina - 1) * limite; // filas que se saltea la base

    // 2. BÚSQUEDA (por n° de venta o nombre del vendedor)
    const busqueda = String(req.query.busqueda || "").trim();
    if (busqueda.length > 50) {
      return res
        .status(400)
        .json({ mensaje: "La búsqueda es demasiado larga" });
    }

    // 3. SELECTS: si llega un valor raro, usamos "todos"
    const pagoQuery = String(req.query.pago || "todos");
    const pago = PAGOS.includes(pagoQuery) ? pagoQuery : "todos";

    const estadoQuery = String(req.query.estado || "cobrado");
    const estado = ESTADOS.includes(estadoQuery) ? estadoQuery : "cobrado";

    // 4. FECHAS
    const desde = String(req.query.desde || "");
    const hasta = String(req.query.hasta || "");

    if (!fechaValida(desde) || !fechaValida(hasta)) {
      return res.status(400).json({ mensaje: "Fecha inválida" });
    }

    // Si hay búsqueda y no se eligió ninguna fecha, se busca en todas las fechas.
    // En ese caso las fechas quedan en null y el SQL las ignora.
    const buscandoSinFechas = busqueda !== "" && desde === "" && hasta === "";

    let fechaDesde = null;
    let fechaHasta = null;

    if (!buscandoSinFechas) {
      // Si falta una fecha usamos la otra; si faltan las dos, usamos hoy
      const hoy = new Date().toLocaleDateString("en-CA"); // "2026-11-30"
      fechaDesde = desde || hasta || hoy;
      fechaHasta = hasta || desde || hoy;

      if (fechaDesde > fechaHasta) {
        return res
          .status(400)
          .json({ mensaje: "'Desde' no puede ser posterior a 'Hasta'" });
      }

      // El máximo permitido es "desde" + 90 días
      const maximo = new Date(fechaDesde);
      maximo.setUTCDate(maximo.getUTCDate() + MAX_DIAS);

      if (new Date(fechaHasta) > maximo) {
        return res
          .status(400)
          .json({ mensaje: `El rango máximo es de ${MAX_DIAS} días` });
      }
    }

    // 5. BÚSQUEDA SEGURA
    // En LIKE, "%" y "_" son comodines. Les ponemos "\" adelante
    // para que cuenten como texto normal.
    const busquedaSegura = busqueda.replace(/[\\%_]/g, "\\$&");
    const patron = `%${busquedaSegura}%`;

    // 6. DE DÓNDE SALEN LOS DATOS Y CÓMO SE FILTRAN
    // v = ventas, u = usuarios (apodos para escribir menos).
    // LEFT JOIN: la venta aparece aunque no tenga usuario.
    const desdeTabla = `FROM ventas v
      LEFT JOIN usuarios u ON u.id = v.usuario_id`;

    // $1..$5 se llenan con el array "valores", en ese mismo orden.
    // "< $2::date + 1" incluye TODO el día "hasta" (hasta las 23:59).
    const where = `($1::date IS NULL OR v.fecha >= $1::date)
  AND ($2::date IS NULL OR v.fecha < $2::date + 1)
  AND ($3::text = 'todos' OR v.forma_pago = $3::text)
  AND ($4::text = 'todos' OR v.estado = $4::text)
  AND (v.id::text LIKE $5 OR u.nombre ILIKE $5)`;

    const valores = [fechaDesde, fechaHasta, pago, estado, patron];

    // 7. LAS VENTAS DE ESTA PÁGINA
    // Los AS le ponen a cada columna el nombre que usa tu grilla.
    // total::float lo convierte a número (Postgres lo manda como texto).
    const { rows } = await pool.query(
      `SELECT v.id, v.fecha, v.estado, v.total::float AS total,
              v.forma_pago AS "medioPago", u.nombre AS vendedor
       ${desdeTabla}
       WHERE ${where}
       ORDER BY v.id DESC
       LIMIT $6 OFFSET $7`,
      [...valores, limite, offset],
    );

    // 8. TOTALES PARA LA PAGINACIÓN Y LAS TARJETAS
    const { rows: resumen } = await pool.query(
      `SELECT COUNT(*) AS total,
          COUNT(*) FILTER (WHERE v.estado = 'cobrado') AS cobradas,
          COALESCE(SUM(v.total) FILTER (WHERE v.estado = 'cobrado'), 0) AS facturado,
          COUNT(*) FILTER (WHERE v.estado = 'anulada') AS anuladas,
          COALESCE(SUM(v.total) FILTER (WHERE v.estado = 'anulada'), 0) AS anulado
   ${desdeTabla}
   WHERE ${where}`,
      valores,
    );

    // 9. RESPUESTA (COUNT y SUM llegan como texto, hay que convertirlos)
    res.json({
      datos: rows,
      total: Number(resumen[0].total),
      cobradas: Number(resumen[0].cobradas),
      totalFacturado: Number(resumen[0].facturado),
      anuladas: Number(resumen[0].anuladas),
      totalAnulado: Number(resumen[0].anulado),
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener las ventas" });
  }
};

export const obtenerVentaPorId = async (req, res) => {
  try {
    const { id } = req.params;
    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    // La venta, con el nombre del vendedor
    const { rows } = await pool.query(
      `SELECT v.id, v.fecha, v.estado, v.total::float AS total,
              v.forma_pago AS "medioPago", u.nombre AS vendedor
       FROM ventas v
       LEFT JOIN usuarios u ON u.id = v.usuario_id
       WHERE v.id = $1`,
      [id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "No se encontró la venta" });
    }

    // Los renglones de esa venta
    const { rows: detalle } = await pool.query(
      `SELECT producto_id AS "productoId",
              nombre_producto AS nombre,
              cantidad,
              precio_venta_unitario::float AS "precioVenta",
              subtotal::float AS subtotal
       FROM detalle_ventas
       WHERE venta_id = $1
       ORDER BY producto_id`,
      [id],
    );

    res.json({ venta: rows[0], detalle });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener la venta" });
  }
};

export const anularVenta = async (req, res) => {
  const { id } = req.params;
  if (!idValido(id)) {
    return res.status(400).json({ mensaje: "Id inválido" });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // PASO 1: pasar a 'anulada' SOLO si está 'cobrado'.
    // Así, aunque aprieten el botón dos veces, el stock se devuelve una sola vez.
    const { rows } = await client.query(
      `UPDATE ventas SET estado = 'anulada'
       WHERE id = $1 AND estado = 'cobrado'
       RETURNING id`,
      [id],
    );

    // PASO 2: si no cambió nada, o no existe o ya estaba anulada
    if (rows.length === 0) {
      await client.query("ROLLBACK");

      const { rows: existe } = await client.query(
        "SELECT id FROM ventas WHERE id = $1",
        [id],
      );
      if (existe.length === 0) {
        return res.status(404).json({ mensaje: "No se encontró la venta" });
      }
      return res.status(400).json({ mensaje: "La venta ya está anulada" });
    }

    // PASO 3: devolver el stock de todos los renglones de la venta.
    // No filtramos por "eliminado": se devuelve aunque el producto esté borrado.
    await client.query(
      `UPDATE productos p
       SET stock = p.stock + d.cantidad
       FROM detalle_ventas d
       WHERE d.venta_id = $1 AND d.producto_id = p.id`,
      [id],
    );

    // PASO 4: confirmar todo
    await client.query("COMMIT");
    res.json({ mensaje: "Venta anulada" });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ mensaje: "Error al anular la venta" });
  } finally {
    client.release();
  }
};

export const insertarVenta = async (req, res) => {
  const { error, datos } = validarBody(req.body);

  if (error) {
    return res.status(400).json({ mensaje: error });
  }

  // Quién está haciendo la venta (lo pone el middleware de login)
  const usuarioId = req.usuario.id;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    let total = 0;
    const renglones = [];

    for (const item of datos.items) {
      // PASO 1: descontar stock de cada producto y juntar sus datos
      const { rows } = await client.query(
        `UPDATE productos SET stock = stock - $1 WHERE id = $2 AND eliminado = false AND (stock >= $1) RETURNING nombre, precio_costo, precio_venta`,
        [item.cantidad, item.productoId],
      );
      // PASO 2: si no devolvió nada, no se pudo descontar
      if (rows.length === 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          mensaje: `Producto inexistente o sin stock suficiente`,
        });
      }
      // PASO 3: acumular el total y guardar el renglón
      const producto = rows[0];
      total = total + Number(producto.precio_venta) * item.cantidad;

      renglones.push({
        productoId: item.productoId,
        nombre: producto.nombre,
        cantidad: item.cantidad,
        precioCosto: Number(producto.precio_costo),
        precioVenta: Number(producto.precio_venta),
      });
    }
    // PASO 4: guardar la venta y recuperar su id

    const resultadoVenta = await client.query(
      `INSERT INTO ventas (forma_pago, total, usuario_id) VALUES ($1,$2,$3) RETURNING id`,
      [datos.formaPago, total, usuarioId],
    );

    const ventaId = resultadoVenta.rows[0].id;
    // PASO 5: guardar cada renglón del detalle
    for (const renglon of renglones) {
      await client.query(
        `INSERT INTO detalle_ventas (venta_id, producto_id, nombre_producto,cantidad,precio_costo_unitario, precio_venta_unitario,subtotal) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          ventaId,
          renglon.productoId,
          renglon.nombre,
          renglon.cantidad,
          renglon.precioCosto,
          renglon.precioVenta,
          renglon.precioVenta * renglon.cantidad,
        ],
      );
    }
    // PASO 6: confirmar todo
    await client.query("COMMIT");
    res.status(201).json({ id: ventaId, total });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ mensaje: "Error al registrar la venta" });
  } finally {
    client.release();
  }
};
