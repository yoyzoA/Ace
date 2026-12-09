// Sale prices: a product is on sale when salePrice is above 0 and below price.
// The store API applies the same rule and charges the sale price.
export const isOnSale = (product) => {
  const sale = Number(product?.salePrice);
  return product?.salePrice != null && sale > 0 && sale < Number(product?.price);
};

// What the customer pays.
export const getPrice = (product) => (isOnSale(product) ? Number(product.salePrice) : Number(product?.price || 0));

export const discountPercent = (product) =>
  isOnSale(product) ? Math.round((1 - Number(product.salePrice) / Number(product.price)) * 100) : 0;
