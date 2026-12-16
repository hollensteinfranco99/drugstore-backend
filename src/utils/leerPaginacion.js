// utils/leerPaginacion.js
export const leerPaginacion = (query) => {
  const pagina = Math.max(parseInt(query.pagina) || 1, 1);
  const limite = Math.min(Math.max(parseInt(query.limite) || 10, 1), 50);
  const offset = (pagina - 1) * limite;

  return { pagina, limite, offset };
};