// One path with a square per dark module: the matrix of the library drawn as it is, with no
// string of markup built by hand and no innerHTML.
export function qrPath(matrix: readonly (readonly boolean[])[]): string {
  const squares: string[] = [];
  matrix.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) squares.push(`M${x} ${y}h1v1h-1z`);
    });
  });
  return squares.join('');
}
