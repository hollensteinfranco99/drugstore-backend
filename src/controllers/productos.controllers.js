import { pool } from "../db.js";

// "favorito" reemplaza a la tabla accesos_rapidos
const COLUMNAS = `
  id, codigo, nombre,
  categoria_id AS "categoriaId",
  precio_costo AS "precioCosto", precio_venta AS "precioVenta",
  stock, stock_minimo AS "stockMinimo", imagen, favorito, eliminado
`;

const CODIGO_REGEX = /^\d{1,8}$/;            // acepta de 1 a 8 números
// Máximo permitido por las columnas INTEGER de Postgres.
const MAX_INT = 2147483647;

// Cantidad máxima de productos favoritos (los que se ven en la pantalla Vender)
const MAX_FAVORITOS = 10;

/* ============================================================
   Helpers de validación
   ============================================================ */

// Entero >= 0 que entre en un INTEGER de Postgres. Sirve para
// categoriaId, stock y stockMinimo.
// Ejemplos: "5" -> 5 | 0 -> 0 | "-1" -> null | "3.5" -> null | "" -> null
const entero = (valor) => {
  const texto = String(valor ?? "").trim();
  return /^\d+$/.test(texto) && Number(texto) <= MAX_INT ? Number(texto) : null;
};

// Decimal >= 0 para los precios. La columna es NUMERIC(12,2): como
// máximo 10 dígitos enteros, por eso el límite < 1e10.
// Ejemplos: "1500.50" -> 1500.5 | "abc" -> null | "-3" -> null
const decimal = (valor) => {
  const texto = String(valor ?? "").trim();
  const numero = Number(texto);
  return texto !== "" && Number.isFinite(numero) && numero >= 0 && numero < 1e10
    ? numero
    : null;
};

// Valida que el id de la URL sea un número entero positivo.
const idValido = (id) => /^\d+$/.test(id) && Number(id) <= MAX_INT;

/* ============================================================
   validarBody
   ============================================================ */
const validarBody = (body) => {
  const codigo = String(body?.codigo ?? "").trim();
  const nombre = String(body?.nombre ?? "").trim();

  // Textos: obligatorios y con el largo que permite VARCHAR(150).
  if (!nombre) return { error: "Falta el nombre" };
  if (nombre.length > 150) return { error: "Nombre: máximo 150 caracteres" };

  if (!CODIGO_REGEX.test(codigo)) {
    return { error: "El código debe tener 7 u 8 números." };
  }

  // Números: cada helper devuelve null si el valor no es válido.
  const categoriaId = entero(body?.categoriaId);
  const precioCosto = decimal(body?.precioCosto);
  const precioVenta = decimal(body?.precioVenta);
  const stock = entero(body?.stock);
  const stockMinimo = entero(body?.stockMinimo);

  if (categoriaId === null) return { error: "Seleccioná una categoría" };
  if (precioCosto === null) return { error: "Precio de costo inválido" };
  if (precioVenta === null) return { error: "Precio de venta inválido" };
  if (stock === null) return { error: "Stock inválido" };
  if (stockMinimo === null) return { error: "Stock mínimo inválido" };

  // Imagen (opcional): llega como base64 (data URL) desde comprimirImagen.
  // Chequeamos que sea una imagen y que no sea gigante (~4 MB de texto),
  // para que nadie guarde cualquier cosa en la base.
  let imagen = null;
  if (body?.imagen) {
    const texto = String(body.imagen);
    if (!texto.startsWith("data:image/")) {
      return { error: "La imagen no tiene un formato válido" };
    }
    if (texto.length > 4_000_000) {
      return { error: "La imagen es demasiado grande" };
    }
    imagen = texto;
  }

  return {
    datos: {
      codigo,
      nombre,
      categoriaId,
      precioCosto,
      precioVenta,
      stock,
      stockMinimo,
      imagen,
    },
  };
};

/* ============================================================
   categoriaDisponible
   ------------------------------------------------------------
   La foreign key de la base solo verifica que la categoría EXISTA
   como fila, pero no mira "eliminado". Como las categorías se borran
   de forma lógica, sin este chequeo se podría guardar un producto en
   una categoría ya eliminada. Por eso preguntamos explícitamente.
   ============================================================ */
const categoriaDisponible = async (categoriaId) => {
  const { rows } = await pool.query(
    `SELECT 1 FROM categorias WHERE id = $1 AND eliminado = false`,
    [categoriaId],
  );
  return rows.length > 0;
};

/* ============================================================
   obtenerProductos (listado)
   ------------------------------------------------------------
   Busca por nombre (contiene) o por código (empieza con), y
   filtra opcionalmente por categoría y por estado de stock.
   Si no vienen (o vienen "todo") no filtra.
   ============================================================ */
// Estados válidos del filtro de stock (los mismos valores que tiene el select del front).
const ESTADOS = ["todo", "pocostock", "sinstock", "constock"];
// Qué productos mostrar: los activos, los anulados, o ambos.
const VISIBILIDADES = ["activos", "inactivos"];

export const obtenerProductos = async (req, res) => {
  try {
    const pagina = Math.max(parseInt(req.query.pagina) || 1, 1);
    const limite = Math.min(Math.max(parseInt(req.query.limite) || 10, 1), 50);
    const busqueda = (req.query.busqueda || "").trim();
    const offset = (pagina - 1) * limite;
    const categoria = String(req.query.categoria || "todo");

    // Si llega un valor raro, se usa el valor por defecto.
    const estadoQuery = String(req.query.estado || "todo");
    const estado = ESTADOS.includes(estadoQuery) ? estadoQuery : "todo";

    const visibilidadQuery = String(req.query.visibilidad || "activos");
    const visibilidad = VISIBILIDADES.includes(visibilidadQuery)
      ? visibilidadQuery
      : "activos";

    const busquedaSegura = busqueda.replace(/[\\%_]/g, "\\$&");
    const patronNombre = `%${busquedaSegura}%`;
    const patronCodigo = `${busquedaSegura}%`;

    // $1 = nombre, $2 = código, $3 = categoría, $4 = visibilidad, $5 = estado
    // Los filtros de stock solo valen para productos activos:
    // un producto anulado no tiene "poco stock" ni "sin stock", está inactivo.
    const where = `(nombre ILIKE $1 OR codigo LIKE $2)
  AND ($3::text = 'todo' OR categoria_id::text = $3::text)
  AND eliminado = ($4::text = 'inactivos')
  AND (
    $5::text = 'todo'
    OR ($5::text = 'pocostock' AND stock <= stock_minimo)
    OR ($5::text = 'sinstock'  AND stock = 0)
    OR ($5::text = 'constock'  AND stock > stock_minimo)
  )`;

    const { rows } = await pool.query(
      `SELECT ${COLUMNAS} FROM productos
       WHERE ${where} ORDER BY id LIMIT $6 OFFSET $7`,
      [patronNombre, patronCodigo, categoria, visibilidad, estado, limite, offset],
    );

    const { rows: conteo } = await pool.query(
      `SELECT COUNT(*) FROM productos WHERE ${where}`,
      [patronNombre, patronCodigo, categoria, visibilidad, estado],
    );

    res.json({ datos: rows, total: Number(conteo[0].count) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener los productos" });
  }
};

export const obtenerResumen = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT stock, stock_minimo, precio_costo
       FROM productos
       WHERE eliminado = false`,
    );

    let stockBajo = 0;
    let valorInventario = 0;

    for (const p of rows) {
      // Los NUMERIC de Postgres llegan como texto, hay que convertirlos.
      const stock = Number(p.stock);
      const minimo = Number(p.stock_minimo);
      const costo = Number(p.precio_costo);

      if (stock <= minimo) stockBajo++;
      valorInventario += stock * costo;
    }

    res.json({
      total: rows.length,
      stockBajo,
      valorInventario,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el resumen" });
  }
};
// Reactiva un producto anulado. Vuelve con el stock que tenía.
// (Al anular se le sacó el favorito, así que vuelve sin favorito.)
export const reactivarProducto = async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    // 1. Buscar el producto
    const { rows: filas } = await pool.query(
      `SELECT categoria_id, eliminado FROM productos WHERE id = $1`,
      [id],
    );

    if (filas.length === 0) {
      return res.status(404).json({ mensaje: "Producto no encontrado" });
    }
    if (!filas[0].eliminado) {
      return res.status(400).json({ mensaje: "El producto ya está activo." });
    }

    // 2. Su categoría pudo haberse eliminado mientras estaba anulado
    if (!(await categoriaDisponible(filas[0].categoria_id))) {
      return res.status(409).json({
        mensaje:
          "La categoría de este producto fue eliminada. No se puede reactivar.",
      });
    }

    // 3. Reactivar. Si otro producto activo ya usa el mismo código,
    //    el índice UNIQUE salta con el error 23505 (se atrapa abajo).
    const { rows } = await pool.query(
      `UPDATE productos SET eliminado = false
       WHERE id = $1 AND eliminado = true
       RETURNING ${COLUMNAS}`,
      [id],
    );

    res.json(rows[0]);
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        mensaje: "Ya existe un producto activo con ese código.",
      });
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error al reactivar el producto" });
  }
};
export const obtenerProductoPorId = async (req, res) => {
  try {
    const { id } = req.params;

    // Validar el id ANTES de consultar la base.
    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    const { rows } = await pool.query(
      `SELECT ${COLUMNAS} FROM productos WHERE id = $1`,
      [id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Producto no encontrado" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el producto" });
  }
};

/* ============================================================
   insertarProducto
   ------------------------------------------------------------
   Orden: 1) validar formato  2) verificar la categoría  3) insertar.
   Los $1..$8 se corresponden uno a uno con las columnas del INSERT
   y con el array de valores (mismo orden).

   Errores de Postgres que se traducen a mensajes claros:
   - 23505: viola un índice UNIQUE (código repetido entre productos
            activos, ver codigo_producto_unico en db.sql).
   - 23503: foreign key (categoría inexistente). Casi nunca llega acá
            por el chequeo de categoriaDisponible, pero queda como red
            de seguridad por si borran la categoría justo en el medio.
   ============================================================ */
export const insertarProducto = async (req, res) => {
  try {
    const { error, datos } = validarBody(req.body);
    if (error) {
      return res.status(400).json({ mensaje: error });
    }

    if (!(await categoriaDisponible(datos.categoriaId))) {
      return res.status(400).json({ mensaje: "La categoría no existe." });
    }

    const { rows } = await pool.query(
      `INSERT INTO productos
        (codigo, nombre, categoria_id, precio_costo,
         precio_venta, stock, stock_minimo, imagen)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${COLUMNAS}`,
      [
        datos.codigo,
        datos.nombre,
        datos.categoriaId,
        datos.precioCosto,
        datos.precioVenta,
        datos.stock,
        datos.stockMinimo,
        datos.imagen,
      ],
    );

    res.status(201).json(rows[0]);
  } catch (error) {
    if (error.code === "23505") {
      return res
        .status(409)
        .json({ mensaje: "Ya existe un producto con ese código." });
    }
    if (error.code === "23503") {
      return res.status(400).json({ mensaje: "La categoría no existe." });
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error al crear el producto" });
  }
};

// Ingreso de stock: suma la cantidad y actualiza el precio de costo.
export const ingresarStock = async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    const cantidad = entero(req.body?.cantidad);
    const precioCosto = decimal(req.body?.precioCosto);

    if (cantidad === null || cantidad < 1) {
      return res.status(400).json({ mensaje: "Cantidad inválida" });
    }
    if (precioCosto === null) {
      return res.status(400).json({ mensaje: "Precio de costo inválido" });
    }

    const { rows } = await pool.query(
      `UPDATE productos
       SET stock = stock + $1, precio_costo = $2
       WHERE id = $3 AND eliminado = false
       RETURNING ${COLUMNAS}`,
      [cantidad, precioCosto, id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Producto no encontrado" });
    }

    res.json(rows[0]);
  } catch (error) {
    // 22003 = número fuera de rango (el stock total no entra en un INTEGER)
    if (error.code === "22003") {
      return res.status(400).json({ mensaje: "La cantidad es demasiado grande" });
    }
    console.error(error);
    res.status(500).json({ mensaje: "Error al ingresar el stock" });
  }
};

export const editarProducto = async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    const { error, datos } = validarBody(req.body);
    if (error) {
      return res.status(400).json({ mensaje: error });
    }

    if (!(await categoriaDisponible(datos.categoriaId))) {
      return res.status(400).json({ mensaje: "La categoría no existe." });
    }

    const { rows } = await pool.query(
      `UPDATE productos
       SET nombre = $1, codigo = $2, categoria_id = $3,
           precio_costo = $4, precio_venta = $5, stock_minimo = $6,
           imagen = $7
       WHERE id = $8 AND eliminado = false
       RETURNING ${COLUMNAS}`,
      [
        datos.nombre,
        datos.codigo,
        datos.categoriaId,
        datos.precioCosto,
        datos.precioVenta,
        datos.stockMinimo,
        datos.imagen,
        id,
      ],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Producto no encontrado" });
    }

    res.json(rows[0]);
  } catch (error) {
    if (error.code === "23505") {
      return res
        .status(409)
        .json({ mensaje: "Ya existe un producto con ese código." });
    }
    if (error.code === "23503") {
      return res.status(400).json({ mensaje: "La categoría no existe." });
    }

    console.error(error);
    res.status(500).json({ mensaje: "Error al modificar el producto" });
  }
};

// Borrado lógico: no borra la fila, la marca como eliminada.
// También le saca el favorito, para que no ocupe uno de los lugares.
export const eliminarProducto = async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    const { rows } = await pool.query(
      `UPDATE productos SET eliminado = true, favorito = false
       WHERE id = $1 AND eliminado = false
       RETURNING ${COLUMNAS}`,
      [id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Producto no encontrado" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al eliminar el producto" });
  }
};

/* ============================================================
   FAVORITOS (reemplazan a los accesos rápidos)
   ============================================================ */

// Los favoritos, para mostrarlos en la pantalla Vender.
// Devuelve lo mismo que devolvían los accesos rápidos, ordenado por nombre.
export const obtenerFavoritos = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, codigo, nombre, stock, precio_venta::float AS "precioVenta"
       FROM productos
       WHERE favorito = true AND eliminado = false
       ORDER BY id DESC`,
    );

    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener los favoritos" });
  }
};

// Marca o desmarca un producto como favorito.
// El front manda: { favorito: true } o { favorito: false }
export const cambiarFavorito = async (req, res) => {
  try {
    const { id } = req.params;
    const { favorito } = req.body ?? {};

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }
    if (typeof favorito !== "boolean") {
      return res.status(400).json({ mensaje: "Favorito inválido" });
    }

    // 1. Cómo está hoy el producto
    const { rows: filas } = await pool.query(
      `SELECT favorito FROM productos WHERE id = $1 AND eliminado = false`,
      [id],
    );
    if (filas.length === 0) {
      return res.status(404).json({ mensaje: "Producto no encontrado" });
    }

    // 2. Si lo está agregando, controlar que no se pase del máximo
    const agregando = favorito && !filas[0].favorito;
    if (agregando) {
      const { rows: conteo } = await pool.query(
        `SELECT COUNT(*) FROM productos WHERE favorito = true AND eliminado = false`,
      );
      if (Number(conteo[0].count) >= MAX_FAVORITOS) {
        return res.status(409).json({
          mensaje: `Ya tenés ${MAX_FAVORITOS} favoritos. Sacá uno para agregar otro.`,
        });
      }
    }

    // 3. Guardar
    const { rows } = await pool.query(
      `UPDATE productos SET favorito = $1
       WHERE id = $2 AND eliminado = false
       RETURNING ${COLUMNAS}`,
      [favorito, id],
    );

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al cambiar el favorito" });
  }
};