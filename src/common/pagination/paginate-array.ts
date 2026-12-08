// DTOs
import { PaginationDto } from './pagination.dto';

//! pagina filas ya calculadas en memoria (reportes agrupados: una fila por empresa o por cajero,
//! pocas filas). Misma forma de `meta` que paginate y paginateAdvanced
export function paginateArray<T>(rows: T[], pagination: PaginationDto) {
  const page = pagination.page ?? 1;
  const limit = pagination.limit ?? 10;
  const offset = (page - 1) * limit;

  const total = rows.length;
  const lastPage = Math.ceil(total / limit);

  return {
    data: rows.slice(offset, offset + limit),
    meta: {
      total,
      page,
      lastPage,
      limit,
      offset,
      hasNextPage: page < lastPage,
      hasPreviousPage: page > 1,
    },
  };
}
