const ASSET = /\.(css|png|jpe?g|svg|webp|woff2?|hdr|glb)(\?.*)?$/i;

export async function load(url, context, nextLoad) {
  if (ASSET.test(url)) return { format: 'module', source: "export default '';", shortCircuit: true };
  return nextLoad(url, context);
}
