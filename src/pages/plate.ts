/** Shows a stored plate as people write it: `B1234XYZ` becomes `B 1234 XYZ`. */
export function formatPlate(plate: string): string {
  return plate.replace(/^([A-Z]+)(\d+)([A-Z]+)$/, "$1 $2 $3");
}
