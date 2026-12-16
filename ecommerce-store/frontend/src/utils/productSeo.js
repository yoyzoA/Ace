// What Google sees about one product: a short description and Product structured data
// (name, photo, brand, price in USD, in stock or not, new or used).
// Used by the product page in the browser and by scripts/generate-product-pages.mjs at
// build time, so both always say the same thing. Plain JS with no Vite-only imports.
import { getPrice } from './pricing.js';

const STORE_NAME = 'ACE Computers SARL';

const plainText = (value) =>
  String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[#*_`>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Search results show about 155 characters, so cut at a word near that.
export const productMetaDescription = (product, maxLength = 155) => {
  const text = plainText(product?.description);
  if (!text) {
    const brand = product?.brand ? `${product.brand} ` : '';
    return `${brand}${product?.name || 'Product'} at ${STORE_NAME}, the computers and games store in Batroun, Lebanon. Pay cash or with Whish, pick up or get it delivered.`;
  }
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:-]+$/, '')}…`;
};

export const productImageUrls = (product, siteUrl) =>
  (product?.images || [])
    .filter((src) => typeof src === 'string' && src.trim())
    .map((src) => (/^https?:\/\//i.test(src) ? src : `${siteUrl}${src.startsWith('/') ? '' : '/'}${src}`));

const isInStock = (product) => {
  if (typeof product?.inStock === 'boolean') return product.inStock;
  const stock = Number(product?.stock ?? 0);
  const reserved = Number(product?.reserved ?? 0);
  return stock - reserved > 0;
};

export const productSchema = (product, siteUrl) => {
  const id = product?.id || product?._id;
  const url = `${siteUrl}/products/${id}`;
  const price = getPrice(product);
  const images = productImageUrls(product, siteUrl);

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product?.name,
    sku: String(id),
    url,
    description: productMetaDescription(product, 5000),
    itemCondition:
      product?.condition === 'used' ? 'https://schema.org/UsedCondition' : 'https://schema.org/NewCondition'
  };

  if (images.length) schema.image = images;
  if (product?.brand) schema.brand = { '@type': 'Brand', name: product.brand };
  if (product?.category) schema.category = product.category;

  if (price > 0) {
    schema.offers = {
      '@type': 'Offer',
      url,
      priceCurrency: 'USD',
      price: price.toFixed(2),
      availability: isInStock(product) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: schema.itemCondition,
      seller: { '@type': 'Organization', name: STORE_NAME }
    };
  }

  return schema;
};
