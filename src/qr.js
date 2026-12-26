// QR codes, drawn as one SVG path. The encoder is only fetched by the two screens that need it.
export async function qr(text) {
  const { encode } = await import('uqr');
  const { data, size } = encode(text, { ecc: 'M', border: 0 });
  let path = '';
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue;
      let n = 1;
      while (row[x + n]) n++;
      path += `M${x} ${y}h${n}v1h-${n}z`;
      x += n;
    }
  });
  return { path, size };
}
