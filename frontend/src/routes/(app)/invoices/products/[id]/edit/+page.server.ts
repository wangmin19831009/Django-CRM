import { m } from '#lib/paraglide/messages.js';
import { fail, redirect, error } from '@sveltejs/kit';
import { getProductForEdit, updateProduct, deleteProduct } from '#lib/server/v2/products.js';
import { readableError } from '#lib/server/v2/form-errors.js';
import { apiStatus } from '#lib/api-errors.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * Editing a catalogue product.
 *
 * Admin-only, and enforced server-side: `getProductForEdit` returns
 * `can_edit: false` for a non-admin without even fetching the row, so the form
 * is never drawn for someone the PUT would refuse; the API refuses it too. The
 * detail fetch is org-scoped, so a foreign or unknown id 404s.
 */
export const load: PageServerLoad = async (event) => {
  try {
    return await getProductForEdit(event, event.params.id);
  } catch (err) {
    if (apiStatus(err) === 404) error(404, m.billing_product_not_found());
    throw err;
  }
};

/** A price is required and must be a number ≥ 0. */
function priceOk(value: string) {
  if (value === '') return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0;
}

export const actions: Actions = {
  save: async (event) => {
    const form = await event.request.formData();
    const name = form.get('name')?.toString().trim() ?? '';
    const sku = form.get('sku')?.toString().trim() ?? '';
    const price = form.get('price')?.toString().trim() ?? '';
    const currency = form.get('currency')?.toString() ?? '';
    const category = form.get('category')?.toString().trim() ?? '';
    const description = form.get('description')?.toString().trim() ?? '';
    const is_active = form.get('is_active') !== 'false';

    const values = { name, sku, price, currency, category, description, is_active };

    if (!name) return fail(400, { values, error: m.billing_product_name_required() });
    if (!priceOk(price)) return fail(400, { values, error: m.billing_product_price_invalid() });

    try {
      await updateProduct(event, event.params.id, values);
    } catch (err) {
      if (apiStatus(err) === 403) {
        return fail(403, { values, error: m.billing_product_edit_denied() });
      }
      if (apiStatus(err) === 404) error(404, m.billing_product_not_found());
      return fail(400, { values, error: readableError(err, m.billing_product_save_failed()) });
    }

    redirect(303, '/invoices/products');
  },

  delete: async (event) => {
    try {
      await deleteProduct(event, event.params.id);
    } catch (err) {
      if (apiStatus(err) === 403) {
        return fail(403, { error: m.billing_product_delete_denied() });
      }
      // 404 means it is already gone: fall through to the list either way.
      if (apiStatus(err) !== 404) {
        return fail(400, { error: readableError(err, m.billing_product_delete_failed()) });
      }
    }

    redirect(303, '/invoices/products');
  }
};
