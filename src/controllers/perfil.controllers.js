import bcrypt from "bcryptjs";
import { pool } from "../db.js";
import { validarPassword } from "../utils/validarPassword.js";

// AJUSTAR: el front muestra "nivelAcceso". Si no tenés esa columna,
// lo derivamos del cargo. Cambiá los textos a lo que quieras mostrar.
const NIVEL_ACCESO = {
  Encargado: "Administrador",
  Vendedor: "Vendedor",
};

// ====================================================================== //
// OBTENER MI PERFIL
// ====================================================================== //
export const obtenerPerfil = async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT nombre, email, dni, telefono, domicilio, cargo,
              TO_CHAR(fecha_ingreso, 'YYYY-MM-DD') AS "fechaIngreso"
       FROM usuarios
       WHERE id = $1 AND eliminado = false AND estado = 'habilitado'`,
      [req.usuario.id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Usuario no encontrado" });
    }

    const perfil = rows[0];
    res.json({
      ...perfil,
      nivelAcceso: NIVEL_ACCESO[perfil.cargo] ?? perfil.cargo,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el perfil" });
  }
};

// ====================================================================== //
// CAMBIAR MI CONTRASEÑA
// ====================================================================== //
export const cambiarPassword = async (req, res) => {
  try {
    const { passwordActual, passwordNueva } = req.body ?? {};

    // 1. Validar lo que llegó
    if (typeof passwordActual !== "string" || !passwordActual) {
      return res.status(400).json({ mensaje: "Ingresá tu contraseña actual." });
    }

    const errorPassword = validarPassword(passwordNueva);
    if (errorPassword) {
      return res.status(400).json({ mensaje: errorPassword });
    }

    if (passwordNueva === passwordActual) {
      return res.status(400).json({ mensaje: "Debe ser distinta a la actual." });
    }

    // 2. Traer el hash guardado de quien tiene la sesión
    const { rows } = await pool.query(
      `SELECT password_hash
       FROM usuarios
       WHERE id = $1 AND eliminado = false AND estado = 'habilitado'`,
      [req.usuario.id],
    );

    if (rows.length === 0 || !rows[0].password_hash) {
      return res.status(404).json({ mensaje: "Usuario no encontrado" });
    }

    // 3. Comprobar la contraseña actual
    const coincide = await bcrypt.compare(passwordActual, rows[0].password_hash);
    if (!coincide) {
      // 400 y no 401: si el front tiene un "401 = cerrar sesión" global,
      // una contraseña mal escrita no debería sacar a la persona.
      return res
        .status(400)
        .json({ mensaje: "La contraseña actual es incorrecta." });
    }

    // 4. Guardar la nueva. Ya la eligió ella, así que no hace falta
    //    obligarla a cambiarla de nuevo en el próximo ingreso.
    const passwordHash = await bcrypt.hash(passwordNueva, 10);
    await pool.query(
      `UPDATE usuarios
       SET password_hash = $1, debe_cambiar_password = false
       WHERE id = $2`,
      [passwordHash, req.usuario.id],
    );

    res.json({ mensaje: "Contraseña actualizada." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al cambiar la contraseña" });
  }
};