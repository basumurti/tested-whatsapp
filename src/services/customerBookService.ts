import type { Customer } from '../types.ts';
import { apiRequest } from './api.ts';

/**
 * Server-backed Customer Book (replaces localStorage, keyed by normalized WhatsApp phone).
 */
export const customerBookService = {
  async list(): Promise<Customer[]> {
    const res = await apiRequest<{ ok: boolean; customers: Customer[] }>('/api/customers');
    return res.customers;
  },

  async save(payload: {
    phone: string;
    name?: string;
    address?: string;
    lat?: number | null;
    lng?: number | null;
    notes?: string;
  }): Promise<Customer> {
    const res = await apiRequest<{ ok: boolean; customer: Customer }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.customer;
  },
};
