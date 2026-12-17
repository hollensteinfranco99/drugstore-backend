import jwt from "jsonwebtoken";
import { pool } from "../db.js";

// Deja pasar solo a quien mandó un token válido y sigue habilitado
export const verificarToken = async (req, res, next) => {
  // El front manda: Authorization: Bearer <token>
  const cabecera = req.headers.authorization || "";
  const token = cabecera.replace("Bearer ", "");

  if (token === "") {
    return res.status(401).json({ mensaje: "Iniciá sesión" });
  }

  // 1. Comprobar que el token sea válido y no haya vencido
  let datosToken;
  try {
    datosToken = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ mensaje: "La sesión venció, iniciá de nuevo" });
  }

  try {
    // 2. Mirar cómo está el usuario HOY en la base (no lo que dice el token)
    const { rows } = await pool.query(
      `SELECT id, cargo, estado FROM usuarios WHERE id = $1`,
      [datosToken.id],
    );

    // 3. Si no existe o lo inhabilitaron, la sesión deja de servir.
    // Va 401 porque el front ya recarga la página ante un 401 y lo manda al login.
    if (rows.length === 0 || rows[0].estado !== "habilitado") {
      return res.status(401).json({ mensaje: "Tu sesión ya no es válida" });
    }

    // 4. Guardamos los datos del usuario en req.usuario.
    // Usamos el cargo de la base: si se lo cambian, vale al instante.
    req.usuario = { id: rows[0].id, cargo: rows[0].cargo };
    next();
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al verificar la sesión" });
  }
};

// Deja pasar solo al Encargado (el administrador)
export const soloAdministrador = (req, res, next) => {
  if (req.usuario.cargo !== "Encargado") {
    return res.status(403).json({ mensaje: "No tenés permiso para esto" });
  }
  next();
};