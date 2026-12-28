/** Shows a stored plate as people write it: `B1234XYZ` becomes `B 1234 XYZ`. */
export function formatPlate(plate: string): string {
  return plate.replace(/^([A-Z]+)(\d+)([A-Z]+)$/, "$1 $2 $3");
}

/** Keeps only capital letters and digits: `b 1234-xyz` becomes `B1234XYZ`. */
export function normalizePlate(plate: string): string {
  return plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The length of a normalized plate. The app refuses all others. */
export function hasPlateLength(plate: string): boolean {
  return plate.length >= 2 && plate.length <= 12;
}

/** New motorcycles can have a temporary number, so an unusual plate is not an error. */
export function isUsualPlate(plate: string): boolean {
  return /^[A-Z]{1,2}\d{1,4}[A-Z]{0,3}$/.test(plate);
}
