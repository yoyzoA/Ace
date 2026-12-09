import { formatPrice } from '../utils/formatters';
import { getPrice, isOnSale } from '../utils/pricing';

// Price with the normal price crossed out when the product is on sale.
// size: 'sm' (cards), 'lg' (product page)
const Price = ({ product, size = 'sm', className = '' }) => {
  const sale = isOnSale(product);
  const main = size === 'lg' ? 'text-3xl' : 'text-lg sm:text-xl';
  const old = size === 'lg' ? 'text-lg' : 'text-xs sm:text-sm';
  return (
    <p className={`flex flex-wrap items-baseline gap-x-2 ${className}`}>
      <span className={`font-display font-semibold tracking-tight ${main} ${sale ? 'text-sale' : 'text-ink'}`}>
        {sale ? <span className="sr-only">Sale price </span> : null}
        {formatPrice(getPrice(product))}
      </span>
      {sale ? (
        <s className={`${old} font-medium text-muted decoration-1`}>
          <span className="sr-only">Was </span>
          {formatPrice(product.price)}
        </s>
      ) : null}
    </p>
  );
};

export default Price;
