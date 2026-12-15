import { pool } from "../db.js";

const MAXIMO = 10;
const ID_MAXIMO = 2147483647;

// La consulta que devuelve los accesos con los datos del producto.
// La uso en dos lugares, por eso la guardo en una variable.
const CONSULTA_ACCESOS = `
  SELECT p.id, p.codigo, p.nombre, p.stock, p.precio_venta::float AS "precioVenta"

  FROM accesos_rapidos a

  JOIN productos p ON p.id = a.producto_id
  WHERE p.eliminado = false
  ORDER BY a.orden`;

// El front manda: { productoIds: [3, 7, 12] }
const validarBody = (body) => {
  const ids = body?.productoIds;

  if (!Array.isArray(ids)) {
    return { error: "Formato inválido" };
  }
  if (ids.length > MAXIMO) {
    return { error: `Máximo ${MAXIMO} accesos rápidos` };
  }

  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];

    // Tiene que ser un número entero positivo
    if (!Number.isInteger(id) || id <= 0 || id > ID_MAXIMO) {
        return { error: "Hay ids inválidos" };
    }
    // Si la primera posición donde aparece no es esta, está repetido
    if (ids.indexOf(id) !== i) {
      return { error: "Hay productos repetidos" };
    }
  }

  return { datos: { ids } };
};

export const obtenerAccesosRapidos = async (req, res) => {
  try {
    const { rows } = await pool.query(CONSULTA_ACCESOS);
    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener los accesos rápidos" });
  }
};


export const guardarAccesosRapidos = async (req, res) => {
  const { error, datos } = validarBody(req.body);
  if (error) {
    return res.status(400).json({ mensaje: error });
  }

  // Pedimos una conexión propia para poder usar la transacción
  const client = await pool.connect();

  try {
    // Verificar que cada producto exista y no esté eliminado
    for (const id of datos.ids) {
      const { rows } = await client.query(
        `SELECT id FROM productos WHERE id = $1 AND eliminado = false`,
        [id],
      );
      if (rows.length === 0) {
        return res
          .status(400)
          .json({ mensaje: "Algún producto no existe o fue eliminado" });
      }
    }

    // Todo lo que está entre BEGIN y COMMIT se guarda junto o no se guarda.
    await client.query("BEGIN");

    // 1. Borrar los accesos anteriores
    await client.query("DELETE FROM accesos_rapidos");

    // 2. Insertar los nuevos, el orden es la posición en la lista
    for (let i = 0; i < datos.ids.length; i++) {
      await client.query(
        `INSERT INTO accesos_rapidos (producto_id, orden) VALUES ($1, $2)`,
        [datos.ids[i], i + 1],
      );
    }

    await client.query("COMMIT");

    // Devolver la lista ya guardada
    const { rows } = await client.query(CONSULTA_ACCESOS);
    res.json(rows);
  } catch (error) {
    // Si algo falló, se deshace todo lo hecho desde el BEGIN
    await client.query("ROLLBACK");
    console.error(error);
    res.status(500).json({ mensaje: "Error al guardar los accesos rápidos" });
  } finally {
    // Siempre devolver la conexión, haya salido bien o mal
    client.release();
  }
};