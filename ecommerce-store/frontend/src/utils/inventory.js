// The website never shows how many units are in stock, only whether a product is in stock.
// The store API sends `inStock` (true/false) instead of the real numbers.
export const MAX_PER_ORDER = 10; // same limit as the store API (orderController MAX_QUANTITY)

export const isInStock = (product) => {
  if (typeof product?.inStock === 'boolean') return product.inStock;
  // sample data used for previews still has numbers
  const stock = Number(product?.stock ?? 0);
  const reserved = Number(product?.reserved ?? 0);
  return Number.isFinite(stock) && Number.isFinite(reserved) && stock - reserved > 0;
};

// How many of this product a customer can put in the cart online.
// The real stock is checked again by the server when the order is placed.
export const getAvailableStock = (product) => (isInStock(product) ? MAX_PER_ORDER : 0);
