import jwt from "jsonwebtoken";

// Deja pasar solo a quien mandó un token válido
export const verificarToken = (req, res, next) => {
  // El front manda: Authorization: Bearer <token>
  const cabecera = req.headers.authorization || "";
  const token = cabecera.replace("Bearer ", "");

  if (token === "") {
    return res.status(401).json({ mensaje: "Iniciá sesión" });
  }

  try {
    // Si el token es válido, guardamos los datos del usuario en req.usuario
    req.usuario = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ mensaje: "La sesión venció, iniciá de nuevo" });
  }
};

// Deja pasar solo al Encargado (el administrador)
export const soloAdministrador = (req, res, next) => {
  if (req.usuario.cargo !== "Encargado") {
    return res.status(403).json({ mensaje: "No tenés permiso para esto" });
  }
  next();
};