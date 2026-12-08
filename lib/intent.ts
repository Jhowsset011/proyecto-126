// Intención de búsqueda deducida de las palabras: compra explícita, precio u oferta, o exploración.
// Es una clasificación del lenguaje, no una probabilidad de compra.
export type Intent = {level: 'alta' | 'media' | 'exploratoria'; reason: string};

const normalize = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function intentFor(query: string): Intent {
  const t = normalize(query);
  if (/como (reparar|instalar|arreglar|configurar)|\b(driver|drivers|manual|reparacion|tutorial|definicion)\b|\bque es\b/.test(t)) return {level: 'exploratoria', reason: 'Consulta de información, configuración o reparación.'};
  if (/\b(comprar|compro|busco|cotizar|cotizacion|disponible|disponibilidad)\b|donde (comprar|consigo|conseguir)|entrega (hoy|inmediata)/.test(t)) return {level: 'alta', reason: 'La frase expresa búsqueda de compra, cotización o disponibilidad.'};
  if (/\b(precio|precios|oferta|ofertas|barato|barata|cuesta|envio|tienda)\b/.test(t)) return {level: 'media', reason: 'La frase evalúa precio, oferta o condiciones de venta.'};
  return {level: 'exploratoria', reason: 'Identifica un producto; no expresa una compra de forma explícita.'};
}
