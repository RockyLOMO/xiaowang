import { svgSpan } from '../../ui/art';
import { renderIngredientSVG } from '../food';
import { s1Asset, s1Img, s1IngredientId, s1ToppingId, withArtFallback } from './assets';

export function ingredientPicture(base: string, ing: { id: string; en: string; zh: string }, size: number, topping = false): HTMLElement {
  const id = topping ? s1ToppingId(ing.id) : s1IngredientId(ing.id);
  const original = (): HTMLElement => {
    const picture = svgSpan(renderIngredientSVG(ing.id, ing.en, ing.zh, size));
    picture.setAttribute('aria-hidden', 'true');
    return picture;
  };
  if (!s1Asset(id)) return original();
  const picture = document.createElement('span');
  picture.className = 'ing-art';
  picture.append(s1Img(base, id, { width: size }));
  return withArtFallback(picture, original);
}
