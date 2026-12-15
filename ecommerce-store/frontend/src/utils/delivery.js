// How an order reaches the customer. These only show the fee on the website:
// the store API charges from its own table (DELIVERY_FEES in orderController.js), so keep both in step.
export const DELIVERY_FEE = 5;

export const DELIVERY_METHODS = ['delivery', 'pickup'];

export const deliveryFeeFor = (method) => (method === 'pickup' ? 0 : DELIVERY_FEE);
