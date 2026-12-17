import bcrypt from "bcryptjs";
import { pool } from "../db.js";
import { idValido } from "../utils/validarId.js";
import { leerPaginacion } from "../utils/leerPaginacion.js";

const CARGOS = ["Encargado", "Vendedor"];
const ESTADOS = ["habilitado", "inhabilitado"];

// Lo que se devuelve al front. La contraseña NUNCA sale de acá.
const COLUMNAS = `
  id, nombre, dni, telefono, domicilio,
  TO_CHAR(fecha_ingreso, 'YYYY-MM-DD') AS "fechaIngreso",
  cargo, estado, email
`;

// Formatos que acepta cada campo
const FECHA_REGEX = /^\d{4}-\d{2}-\d{2}$/; // 2000-01-15
const DNI_REGEX = /^\d{7,8}$/; // 7 u 8 números
const TELEFONO_REGEX = /^\d{10}$/; // 10 números
const EMAIL_REGEX = /^\S+@\S+\.\S+$/; // algo@algo.algo

const CAMPOS_OBLIGATORIOS = [
  "nombre",
  "dni",
  "telefono",
  "domicilio",
  "fechaIngreso",
  "cargo",
  "estado",
];

// ====================================================================== //
// VALIDACIONES
// ====================================================================== //

const validarAcceso = (body, passwordObligatoria) => {
  const { email, password } = body;

  if (typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
    return "El email no es válido";
  }
  if (email.trim().length > 100) {
    return "El email no puede superar los 100 caracteres";
  }

  // Si no es obligatoria y no escribió nada, se mantiene la actual
  if (passwordObligatoria || password) {
    if (typeof password !== "string" || password.length < 8) {
      return "La contraseña debe tener al menos 8 caracteres";
    }
    if (password.length > 50) {
      return "La contraseña no puede superar los 50 caracteres";
    }
    if (!/[A-Z]/.test(password)) {
      return "La contraseña debe incluir al menos una mayúscula";
    }
  }

  return "";
};

// Revisa el body de crear/editar.
// Devuelve { error: "mensaje" } si algo está mal,
// o { datos: {...} } con los datos personales ya limpios (sin espacios de más).
const validarBody = (body, passwordObligatoria) => {
  const datos = {};
  const faltantes = [];

  for (const campo of CAMPOS_OBLIGATORIOS) {
    const valor = String(body?.[campo] ?? "").trim();
    if (valor) {
      datos[campo] = valor;
    } else {
      faltantes.push(campo);
    }
  }

  if (faltantes.length > 0) {
    return { error: `Faltan campos: ${faltantes.join(", ")}` };
  }

  if (datos.nombre.length > 100) {
    return { error: "El nombre no puede superar los 100 caracteres." };
  }
  if (datos.domicilio.length > 150) {
    return { error: "El domicilio no puede superar los 150 caracteres." };
  }
  if (!DNI_REGEX.test(datos.dni)) {
    return { error: "El DNI debe tener 7 u 8 números." };
  }
  if (!TELEFONO_REGEX.test(datos.telefono)) {
    return { error: "El teléfono debe tener 10 números." };
  }
  if (!FECHA_REGEX.test(datos.fechaIngreso)) {
    return { error: "La fecha de ingreso debe tener el formato AAAA-MM-DD." };
  }
  if (!CARGOS.includes(datos.cargo)) {
    return { error: "El cargo no es válido." };
  }
  if (!ESTADOS.includes(datos.estado)) {
    return { error: "El estado no es válido." };
  }

  const errorAcceso = validarAcceso(body, passwordObligatoria);
  if (errorAcceso) {
    return { error: errorAcceso };
  }

  return { datos };
};

// ====================================================================== //
// AYUDAS PARA GUARDAR
// ====================================================================== //

// Arma el acceso al sistema: email + contraseña encriptada.
// Si al editar no escribió contraseña nueva, se mantiene la que ya tenía
// (por eso recibe "actual", la fila tal como está hoy en la base).
const armarAcceso = async (body, actual = null) => {
  // Se guarda en minúsculas: el email no distingue mayúsculas
  const email = body.email.trim().toLowerCase();

  if (body.password) {
    // Contraseña nueva: la persona debe cambiarla en su primer ingreso
    const passwordHash = await bcrypt.hash(body.password, 10);
    return { email, passwordHash, debeCambiarPassword: true };
  }

  return {
    email,
    passwordHash: actual.password_hash,
    debeCambiarPassword: actual.debe_cambiar_password,
  };
};

// Errores de la base que se deben a lo que escribió la persona.
// Devuelve true si ya respondió, false si el error es otro.
const responderErrorDeGuardado = (error, res) => {
  // 23505 = valor repetido: miramos cuál de los dos índices falló
  if (error.code === "23505") {
    if (error.constraint === "usuarios_dni_idx") {
      res.status(409).json({
        campo: "dni",
        mensaje: "Ya existe una persona con ese DNI.",
      });
      return true;
    }
    if (error.constraint === "usuarios_email_idx") {
      res.status(409).json({
        campo: "email",
        mensaje: "Ya existe un usuario con ese email.",
      });
      return true;
    }
  }

  // Fecha con buen formato pero que no existe (ej: 2000-99-99)
  if (error.code === "22007" || error.code === "22008") {
    res.status(400).json({ mensaje: "La fecha de ingreso no es válida." });
    return true;
  }

  return false;
};

// ====================================================================== //
// LISTADO (con búsqueda, filtros y paginación)
// Trae habilitados e inhabilitados; el filtro "estado" es opcional.
// ====================================================================== //
export const obtenerUsuarios = async (req, res) => {
  try {
    const { limite, offset } = leerPaginacion(req.query);

    const busqueda = (req.query.busqueda || "").trim();

    // Los filtros pueden ser un valor válido o "todo"
    const cargo = req.query.cargo || "todo";
    const estado = req.query.estado || "todo";

    if (cargo !== "todo" && !CARGOS.includes(cargo)) {
      return res.status(400).json({ mensaje: "Cargo inválido" });
    }
    if (estado !== "todo" && !ESTADOS.includes(estado)) {
      return res.status(400).json({ mensaje: "Estado inválido" });
    }

    // Escapar % y _ para que se busquen literalmente
    const busquedaSegura = busqueda.replace(/[\\%_]/g, "\\$&");
    const patronTexto = `%${busquedaSegura}%`; // nombre o email: contiene
    const patronDni = `${busquedaSegura}%`; // dni: empieza con

    // El filtro se usa en dos consultas: la de los datos y la del conteo
    // $1 = patronTexto, $2 = patronDni, $3 = cargo, $4 = estado
    const where = `(nombre ILIKE $1 OR email ILIKE $1 OR dni LIKE $2)
      AND ($3::text = 'todo' OR cargo = $3::text)
      AND ($4::text = 'todo' OR estado = $4::text)`;

    // 1) Las personas de esta página ($5 = limite, $6 = offset)
    const { rows } = await pool.query(
      `SELECT ${COLUMNAS} FROM usuarios
       WHERE ${where}
       ORDER BY id
       LIMIT $5 OFFSET $6`,
      [patronTexto, patronDni, cargo, estado, limite, offset],
    );

    // 2) El total que cumple el filtro (para saber cuántas páginas hay)
    const { rows: conteo } = await pool.query(
      `SELECT COUNT(*) FROM usuarios WHERE ${where}`,
      [patronTexto, patronDni, cargo, estado],
    );

    res.json({ datos: rows, total: Number(conteo[0].count) });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener los usuarios" });
  }
};

// ====================================================================== //
// OBTENER UNO (para el formulario de editar)
// ====================================================================== //
export const obtenerUsuarioPorId = async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    const { rows } = await pool.query(
      `SELECT ${COLUMNAS} FROM usuarios WHERE id = $1`,
      [id],
    );

    if (rows.length === 0) {
      return res.status(404).json({ mensaje: "Usuario no encontrado" });
    }

    res.json(rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener el usuario" });
  }
};

// ====================================================================== //
// NUEVO
// ====================================================================== //
export const insertarUsuario = async (req, res) => {
  try {
    const { error, datos } = validarBody(req.body, true);
    if (error) {
      return res.status(400).json({ mensaje: error });
    }

    const acceso = await armarAcceso(req.body);

    const { rows } = await pool.query(
      `INSERT INTO usuarios
         (nombre, dni, telefono, domicilio, fecha_ingreso, cargo, estado,
          email, password_hash, debe_cambiar_password)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING ${COLUMNAS}`,
      [
        datos.nombre,
        datos.dni,
        datos.telefono,
        datos.domicilio,
        datos.fechaIngreso,
        datos.cargo,
        datos.estado,
        acceso.email,
        acceso.passwordHash,
        acceso.debeCambiarPassword,
      ],
    );

    res.status(201).json(rows[0]);
  } catch (error) {
    if (responderErrorDeGuardado(error, res)) return;

    console.error(error);
    res.status(500).json({ mensaje: "Error al insertar el usuario" });
  }
};

// ====================================================================== //
// EDITAR
// ====================================================================== //
export const editarUsuario = async (req, res) => {
  try {
    const { id } = req.params;

    if (!idValido(id)) {
      return res.status(400).json({ mensaje: "Id inválido" });
    }

    // 1. Cómo está hoy en la base (contraseña, cargo y estado actuales)
    // NUEVO: se agregaron cargo y estado al SELECT
    const { rows: filas } = await pool.query(
      `SELECT password_hash, debe_cambiar_password, cargo, estado
       FROM usuarios
       WHERE id = $1`,
      [id],
    );
    if (filas.length === 0) {
      return res.status(404).json({ mensaje: "Usuario no encontrado" });
    }
    const actual = filas[0];

    // 2. Validar (la contraseña nunca es obligatoria al editar: ya tiene una)
    const { error, datos } = validarBody(req.body, false);
    if (error) {
      return res.status(400).json({ mensaje: error });
    }

    // NUEVO: 3. Si escribió una contraseña nueva, no puede ser igual a la actual
    if (req.body.password) {
      const esLaMisma = await bcrypt.compare(
        req.body.password,
        actual.password_hash,
      );
      if (esLaMisma) {
        return res.status(409).json({
          campo: "password",
          mensaje: "La nueva contraseña debe ser distinta a la actual.",
        });
      }
    }

    // NUEVO: 4. Tiene que quedar al menos un Encargado habilitado.
    // Si hoy es Encargado habilitado y deja de serlo (cambia el cargo o lo
    // inhabilita), tiene que existir otro Encargado habilitado.
    const eraEncargadoActivo =
      actual.cargo === "Encargado" && actual.estado === "habilitado";
    const seguiraSiendoEncargadoActivo =
      datos.cargo === "Encargado" && datos.estado === "habilitado";

    if (eraEncargadoActivo && !seguiraSiendoEncargadoActivo) {
      const { rows: otros } = await pool.query(
        `SELECT 1 FROM usuarios
         WHERE cargo = 'Encargado' AND estado = 'habilitado' AND id <> $1
         LIMIT 1`,
        [id],
      );
      if (otros.length === 0) {
        // Sin "campo": el front lo muestra como toast
        return res.status(400).json({
          mensaje: "Tiene que quedar al menos un Encargado habilitado.",
        });
      }
    }

    // 5. Armar el acceso y actualizar
    const acceso = await armarAcceso(req.body, actual);

    const { rows } = await pool.query(
      `UPDATE usuarios
       SET nombre = $1, dni = $2, telefono = $3, domicilio = $4,
           fecha_ingreso = $5, cargo = $6, estado = $7,
           email = $8, password_hash = $9, debe_cambiar_password = $10
       WHERE id = $11
       RETURNING ${COLUMNAS}`,
      [
        datos.nombre,
        datos.dni,
        datos.telefono,
        datos.domicilio,
        datos.fechaIngreso,
        datos.cargo,
        datos.estado,
        acceso.email,
        acceso.passwordHash,
        acceso.debeCambiarPassword,
        id,
      ],
    );

    res.json(rows[0]);
  } catch (error) {
    if (responderErrorDeGuardado(error, res)) return;

    console.error(error);
    res.status(500).json({ mensaje: "Error al editar el usuario" });
  }
};