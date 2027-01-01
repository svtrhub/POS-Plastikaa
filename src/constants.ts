export interface CategoryMeta {
  key: string;
  label: string;
  color: string;
  bg: string;
  text: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    key: 'Kantong & Plastik',
    label: 'Kantong',
    color: '#0E7C86',
    bg: '#E6F5F6',
    text: '#0B5E66',
  },
  {
    key: 'Wadah Makanan & Pembungkus',
    label: 'Wadah Makan',
    color: '#1D6FA5',
    bg: '#E8F2F9',
    text: '#144F78',
  },
  {
    key: 'Wadah Minuman & Sedotan',
    label: 'Minuman',
    color: '#1E8E5A',
    bg: '#E8F7EF',
    text: '#14633E',
  },
  {
    key: 'Tisu, ATK & Perlengkapan',
    label: 'Tisu & ATK',
    color: '#65A30D',
    bg: '#F1F8E5',
    text: '#467009',
  },
  {
    key: 'Alat Makan & Tusuk',
    label: 'Alat Makan',
    color: '#D97706',
    bg: '#FEF3E2',
    text: '#9A5404',
  },
];

export const DEFAULT_CATEGORY_META: CategoryMeta = {
  key: 'Lainnya',
  label: 'Lainnya',
  color: '#64748B',
  bg: '#F1F5F9',
  text: '#334155',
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
