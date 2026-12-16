import { pool } from "../db.js";
import { idValido, MAX_INT } from "../utils/validarId.js";
import { leerPaginacion } from "../utils/leerPaginacion.js";
import { CARGO_SIN_ACCESO, EMAIL_REGEX } from "../utils/constantes.js";

const COLUMNAS = `
  id, descripcion, eliminado
`;

// Valida que el id de la URL sea un número entero positivo.
const idValido = (id) => /^\d+$/.test(id) && Number(id) <= 2147483647;

const validarBody = (body) => {
  const descripcion = String(body?.descripcion ?? "").trim();
  if (!descripcion) return { error: "Falta la descripción" };
  if (descripcion.length > 150) return { error: "Máximo 150 caracteres" };
  return { datos: { descripcion } };
};
export const obtenerCategorias = async (req, res) => {
  try {
    // Leer lo que manda el front en la URL
    // Llega todo en texto, puede venir vacio o con basura
    const pagina = Math.max(parseInt(req.query.pagina) || 1, 1);
    const limite = Math.min(Math.max(parseInt(req.query.limite) || 10, 1), 50);
    const busqueda = (req.query.busqueda || "").trim();
    const offset = (pagina - 1) * limite;

    // Agregar barra invertida para evitar confusion
    const busquedaSegura = busqueda.replace(/[\\%_]/g, "\\$&");

    // armar los patrones de busquedas
    const patronDescripcion = `%${busquedaSegura}%`;

    // 4. El filtro (WHERE). Lo guardo en una variable porque lo uso
    //    en dos consultas: la de los datos y la del conteo.
    const where = `eliminado = false AND (descripcion ILIKE $1)`;

    const { rows } = await pool.query(
      `SELECT ${COLUMNAS} FROM categorias
      WHERE ${where} ORDER BY id LIMIT $2 OFFSET $3`,
      [patronDescripcion, limite, offset],
    );

    const { rows: conteo } = await pool.query(
      `SELECT COUNT(*) FROM categorias WHERE ${where}`,
      [patronDescripcion],
    );

    res.json({ datos: rows, total: Number(conteo[0].count) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener las categorias" });
  }
};
export const obtenerCategoriaPorId = async (req, res) => {
  try {
    const { id } = req.params;

    // CAMBIO 5: validar el id ANTES de consultar la base.
    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    const { rows } = await pool.query(
      `SELECT ${COLUMNAS} FROM categorias WHERE id = $1 AND eliminado = false`,
      [id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Categoria no encontrada" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener la categoria" });
  }
};
export const insertarCategoria = async (req, res) => {
  try {
    // validar el body antes de insertar.
    const { error, datos } = validarBody(req.body);
    if (error) {
      return res.status(400).json({ mensaje: error });
    }

    // usar `datos` (limpios y validados) 
    const { rows } = await pool.query(
      `INSERT INTO categorias
        (descripcion)
       VALUES ($1)
       RETURNING ${COLUMNAS}`,
      [
        datos.descripcion,
      ],
    );

    res.status(201).json(rows[0]);
  } catch (error) {
    // 23505 = violación de restricción UNIQUE.
if (error.code === "23505") {
  return res.status(409).json({ mensaje: "Ya existe una categoría con esa descripción." });
}
    console.error(error);
    res.status(500).json({ mensaje: "Error al crear la categoria" });
  }
};
export const editarCategoria = async (req, res) => {
  try {
    const { id } = req.params;

    // validar el id 
    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    // CAMBIO 11: validar el body (igual que en insertar).
    const { error, datos } = validarBody(req.body);
    if (error) {
      return res.status(400).json({ mensaje: error });
    }

    // Antes desestructurabas req.body; ahora usamos `datos`, ya limpios.
    // El UPDATE sigue usando solo los 8 campos: nadie puede cambiar
    // "eliminado" ni "id" mandando un body modificado.
    const { rows } = await pool.query(
      `UPDATE categorias
       SET descripcion = $1 WHERE id = $2 AND eliminado = false
       RETURNING ${COLUMNAS}`,
      [
        datos.descripcion,
        id,
      ],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Categoria no encontrada" });
    }

    res.json(rows[0]);
  } catch (error) {

if (error.code === "23505") {
  return res.status(409).json({ mensaje: "Ya existe una categoría con esa descripción." });
}
    console.error(error);
    res.status(500).json({ mensaje: "Error al modificar la categoria" });
  }
};
// Borrado lógico: no borra la fila, la marca como eliminada
export const eliminarCategoria = async (req, res) => {
  try {
    const { id } = req.params;

    // validar el id 
    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }
    
    const { rows } = await pool.query(
  `UPDATE categorias SET eliminado = true
   WHERE id = $1 AND eliminado = false
   RETURNING ${COLUMNAS}`,
  [id],
);

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Categorias no encontrada" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al eliminar la categoria" });
  }
};
export const obtenerCategoriasOpciones = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, descripcion FROM categorias
       WHERE eliminado = false ORDER BY descripcion`,
    );
    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener las categorias" });
  }
};