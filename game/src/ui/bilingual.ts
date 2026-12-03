import type { ItemCategory, SettingsRecord } from '../core/types';
import { h } from './dom';

export function bilingual(en: string, zh: string, mode: SettingsRecord['languageMode'] = 'en-zh'): HTMLElement {
  const english = h('span', { lang: 'en' }, en);
  const chinese = h('span', { lang: 'zh-CN' }, zh);
  return h('span', { class: 'bilingual-label' }, ...(mode === 'zh-en' ? [chinese, english] : mode === 'en' ? [english] : [english, chinese]));
}

export const ITEM_CATEGORY_EN: Record<ItemCategory, string> = {
  hair: 'Hair', dress: 'Dresses', shoes: 'Shoes', accessory: 'Accessories', makeup: 'Makeup', pet: 'Pet Accessories',
};
