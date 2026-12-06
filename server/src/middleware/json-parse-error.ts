import type { ErrorRequestHandler } from 'express';
import type { ApiError } from '@sea-battle/api-contract';

export const handleJsonParseError: ErrorRequestHandler = (
  error,
  _req,
  res,
  next,
) => {
  if (
    error instanceof SyntaxError &&
    'type' in error &&
    error.type === 'entity.parse.failed'
  ) {
    const response: ApiError = {
      error: {
        code: 'INVALID_REQUEST',
        message: 'Request body must contain valid JSON.',
      },
    };
    return res.status(400).json(response);
  }
  return next(error);
};
