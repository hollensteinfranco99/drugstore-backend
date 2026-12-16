import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { pool } from "../db.js";
import { validarPassword } from "../utils/validarPassword.js";
import { enviarCodigoRecuperacion } from "../utils/mailer.js";
import { CARGO_SIN_ACCESO } from "../utils/constantes.js";

// El Cadete no usa el sistema, por eso no tiene acceso

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const CODIGO_REGEX = /^\d{6}$/;

const MINUTOS_VALIDEZ = 10; // cuánto dura el código
const MINUTOS_ENTRE_PEDIDOS = 1; // espera mínima para pedir otro
const MAX_INTENTOS = 5; // errores permitidos por código

// ====================================================================== //
// LOGIN
// ====================================================================== //
export const login = async (req, res) => {
  try {
    // 1. LO QUE ESCRIBIÓ EL USUARIO
    const email = String(req.body?.email ?? "").trim();
    const password = String(req.body?.password ?? "");

    if (email === "" || password === "") {
      return res.status(400).json({ mensaje: "Completá email y contraseña" });
    }

    // 2. BUSCAR AL USUARIO (sin distinguir mayúsculas, solo los no eliminados)
    const { rows } = await pool.query(
      `SELECT id, nombre, email, password_hash, cargo, estado
       FROM usuarios
       WHERE LOWER(email) = LOWER($1) AND eliminado = false`,
      [email],
    );

    // Si no existe (o no tiene contraseña) damos el mismo mensaje que si la
    // contraseña está mal, así nadie puede averiguar qué emails existen
    if (rows.length === 0 || !rows[0].password_hash) {
      return res.status(401).json({ mensaje: "Email o contraseña incorrectos" });
    }
    const usuario = rows[0];

    // 3. COMPARAR LA CONTRASEÑA CON EL HASH GUARDADO
    const coincide = await bcrypt.compare(password, usuario.password_hash);
    if (!coincide) {
      return res.status(401).json({ mensaje: "Email o contraseña incorrectos" });
    }

    // 4. QUE ESTÉ HABILITADO Y QUE NO SEA CADETE
    if (usuario.estado !== "habilitado") {
      return res.status(403).json({ mensaje: "El usuario está inhabilitado" });
    }
    if (usuario.cargo === CARGO_SIN_ACCESO) {
      return res
        .status(403)
        .json({ mensaje: "Tu usuario no tiene acceso al sistema" });
    }

    // 5. CREAR EL TOKEN (dura 8 horas)
    const token = jwt.sign(
      { id: usuario.id, cargo: usuario.cargo },
      process.env.JWT_SECRET,
      { expiresIn: "8h" },
    );

    // 6. RESPUESTA (nunca se manda el password_hash)
    res.json({
      token,
      id: usuario.id,
      nombre: usuario.nombre,
      email: usuario.email,
      cargo: usuario.cargo,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al iniciar sesión" });
  }
};

// ====================================================================== //
// RECUPERAR CONTRASEÑA - PASO 1: PEDIR EL CÓDIGO
// Siempre responde lo mismo, exista o no el email.
// ====================================================================== //
export const solicitarCodigo = async (req, res) => {
  const respuestaGenerica = {
    mensaje: "Si el email está registrado, te enviamos un código.",
  };

  try {
    const email = String(req.body?.email ?? "").trim();
    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ mensaje: "Ingresá un email válido." });
    }

    const { rows } = await pool.query(
      `SELECT id, nombre, email, codigo_expira
       FROM usuarios
       WHERE LOWER(email) = LOWER($1)
         AND eliminado = false
         AND estado = 'habilitado'
         AND cargo <> $2
         AND password_hash IS NOT NULL`,
      [email, CARGO_SIN_ACCESO],
    );

    // Si no existe, hacemos como si todo hubiera salido bien
    if (rows.length === 0) return res.json(respuestaGenerica);
    const usuario = rows[0];

    // Un pedido por minuto: si el último código es muy reciente, no se manda otro
    if (usuario.codigo_expira) {
      const msRestantes = usuario.codigo_expira.getTime() - Date.now();
      const msMaximo = (MINUTOS_VALIDEZ - MINUTOS_ENTRE_PEDIDOS) * 60 * 1000;
      if (msRestantes > msMaximo) return res.json(respuestaGenerica);
    }

    // Código de 6 dígitos (con ceros adelante si hace falta)
    const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    const codigoHash = await bcrypt.hash(codigo, 10);

    // Se guarda hasheado; un código nuevo pisa al anterior
    await pool.query(
      `UPDATE usuarios
       SET codigo_hash = $1,
           codigo_expira = now() + ($2 || ' minutes')::interval,
           codigo_intentos = 0
       WHERE id = $3`,
      [codigoHash, String(MINUTOS_VALIDEZ), usuario.id],
    );

    try {
      await enviarCodigoRecuperacion({
        para: usuario.email,
        nombre: usuario.nombre,
        codigo,
      });
    } catch (errorMail) {
      // Si el mail no salió, borramos el código para no bloquear el reintento
      console.error("No se pudo enviar el mail:", errorMail);
      await pool.query(
        `UPDATE usuarios
         SET codigo_hash = NULL, codigo_expira = NULL, codigo_intentos = 0
         WHERE id = $1`,
        [usuario.id],
      );
    }

    res.json(respuestaGenerica);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al enviar el código" });
  }
};

// ====================================================================== //
// RECUPERAR CONTRASEÑA - PASO 2: CÓDIGO + CONTRASEÑA NUEVA
// Los errores van con 400 (nunca 401): configurarFetch recarga la página
// ante cualquier 401.
// ====================================================================== //
export const restablecerPassword = async (req, res) => {
  const codigoInvalido = {
    mensaje: "El código es incorrecto o venció. Pedí uno nuevo.",
  };

  try {
    const email = String(req.body?.email ?? "").trim();
    const codigo = String(req.body?.codigo ?? "").trim();
    const passwordNueva = req.body?.passwordNueva;

    if (!EMAIL_REGEX.test(email) || !CODIGO_REGEX.test(codigo)) {
      return res.status(400).json(codigoInvalido);
    }

    const errorPassword = validarPassword(passwordNueva);
    if (errorPassword) {
      return res.status(400).json({ mensaje: errorPassword });
    }

    const { rows } = await pool.query(
      `SELECT id, codigo_hash, codigo_expira, codigo_intentos
       FROM usuarios
       WHERE LOWER(email) = LOWER($1)
         AND eliminado = false
         AND estado = 'habilitado'`,
      [email],
    );

    const usuario = rows[0];
    const sinCodigoVigente =
      !usuario ||
      !usuario.codigo_hash ||
      usuario.codigo_expira.getTime() < Date.now() ||
      usuario.codigo_intentos >= MAX_INTENTOS;

    if (sinCodigoVigente) return res.status(400).json(codigoInvalido);

    const coincide = await bcrypt.compare(codigo, usuario.codigo_hash);

    if (!coincide) {
      // Sumamos el intento; al llegar al máximo, el código se anula
      await pool.query(
        `UPDATE usuarios
         SET codigo_intentos = codigo_intentos + 1,
             codigo_hash = CASE WHEN codigo_intentos + 1 >= $2
                                THEN NULL ELSE codigo_hash END
         WHERE id = $1`,
        [usuario.id, MAX_INTENTOS],
      );
      return res.status(400).json(codigoInvalido);
    }

    // Código correcto: se guarda la contraseña y el código queda inutilizable
    const passwordHash = await bcrypt.hash(passwordNueva, 10);
    await pool.query(
      `UPDATE usuarios
       SET password_hash = $1,
           debe_cambiar_password = false,
           codigo_hash = NULL,
           codigo_expira = NULL,
           codigo_intentos = 0
       WHERE id = $2`,
      [passwordHash, usuario.id],
    );

    res.json({ mensaje: "Contraseña actualizada." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al restablecer la contraseña" });
  }
};