// utils/validarId.js
export const MAX_INT = 2147483647; // el entero más grande que acepta Postgres

export const idValido = (id) => /^\d+$/.test(id) && Number(id) <= MAX_INT;