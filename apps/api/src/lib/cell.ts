import { cellToParent, getResolution, isValidCell } from 'h3-js';
import { z } from 'zod';

export const CHECK_IN_RES = 7;

/** A valid H3 cell at resolution 7, in the one lowercase form, so a cell never has two spellings. */
export const checkInCell = z
  .string()
  .regex(/^[0-9a-f]{15}$/, 'must be an H3 cell id')
  .refine((cell) => isValidCell(cell) && getResolution(cell) === CHECK_IN_RES, 'must be an H3 cell at resolution 7');

export const parentCells = (cell: string) => ({
  r6: cellToParent(cell, 6),
  r5: cellToParent(cell, 5),
  r4: cellToParent(cell, 4),
});
