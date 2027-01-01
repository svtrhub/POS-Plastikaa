export interface CategoryMeta {
  key: string;
  label: string;
  color: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    key: 'Kantong & Plastik',
    label: 'Kantong',
    color: '#0F6B75',
  },
  {
    key: 'Wadah Makanan & Pembungkus',
    label: 'Wadah Makan',
    color: '#2B5F8A',
  },
  {
    key: 'Wadah Minuman & Sedotan',
    label: 'Minuman',
    color: '#2A7B56',
  },
  {
    key: 'Tisu, ATK & Perlengkapan',
    label: 'Tisu & ATK',
    color: '#6D7F2E',
  },
  {
    key: 'Alat Makan & Tusuk',
    label: 'Alat Makan',
    color: '#A86424',
  },
];

export const DEFAULT_CATEGORY_META: CategoryMeta = {
  key: 'Lainnya',
  label: 'Lainnya',
  color: '#889390',
};

export function getCategoryMeta(category: string): CategoryMeta {
  const hit = CATEGORIES.find((c) => c.key === category);
  return hit || DEFAULT_CATEGORY_META;
}

export const STORE_INFO = {
  name: 'PLASTIKAA',
  address: 'Jl. Seroja No. 26',
  footerLine1: 'Terimakasih telah memilih kami.',
  footerLine2: 'Plastikaa Jl. Seroja No. 26',
} as const;

export const MIN_API_VERSION = 1;
