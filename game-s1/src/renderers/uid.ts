/**
 * SVG 实例的 id 作用域。
 * 同一份图形在一页里会出现多次（相册里多张同背景的照片、衣橱和商店里的同款图标），
 * defs 里的 id 重名时 url(#id) 可能引用到别的实例。每渲染一次就换一个后缀，互不干扰。
 */

let counter = 0;

export function svgUid(): string {
  counter = (counter + 1) % 0xfffff;
  return counter.toString(36);
}

/**
 * 把一段 SVG 里的 id="x" 以及对它的引用 url(#x) / href="#x" 都加上实例后缀。
 * 只匹配独立的 id 属性，不会动到 data-id、aria-label 之类的属性。
 */
export function scopeIds(markup: string, uid: string): string {
  const ids = new Set<string>();
  for (const m of markup.matchAll(/(^|\s)id="([^"]+)"/g)) ids.add(m[2]);
  if (!ids.size) return markup;
  let out = markup.replace(/(^|\s)id="([^"]+)"/g, (_m, lead: string, id: string) => `${lead}id="${id}_${uid}"`);
  for (const id of ids) {
    out = out.split(`url(#${id})`).join(`url(#${id}_${uid})`).split(`="#${id}"`).join(`="#${id}_${uid}"`);
  }
  return out;
}
