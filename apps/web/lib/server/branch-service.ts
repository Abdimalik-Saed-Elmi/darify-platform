'use server';

import { API_URL } from '../config';
import { cookies } from 'next/headers';

export type Branch = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  country?: string;
  createdAt?: string;
  updatedAt?: string;
  _count?: { users: number; bookings: number };
  users?: Array<{ id: string; name: string; email: string; role: string }>;
  isActive?: boolean;
};

export async function fetchBranchById(branchId: string): Promise<Branch> {
  try {
    const cookieStore = await cookies();
    const authToken =  cookieStore.get('auth_token');
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken.value}`;
    }
    
    const response = await fetch(`${API_URL}/api/v1/agency/admin/branch/${branchId}`, {
      headers,
      cache: 'no-store',
    });
    
    if (!response.ok) {
      // Try to get error details from response
      let errorMessage = `Failed to fetch branch: ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {
        // Unable to parse error as JSON, use default error message
      }
      throw new Error(errorMessage);
    }
    
    const data = await response.json();
    return data.data || data;
  } catch (error) {
    console.error('Error fetching branch:', error);
    throw error;
  }
}

export async function fetchBranches(params?: {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}): Promise<{
  branches: Branch[];
  page: number;
  limit: number;
  total: number;
}> {
  try {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.search) query.set("search", params.search);
    if (params?.sortBy) query.set("sortBy", params.sortBy);
    if (params?.sortOrder) query.set("sortOrder", params.sortOrder);
    
    const cookieStore = await cookies();
    const authToken = cookieStore.get('auth_token');
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken.value}`;
    }
    
    const response = await fetch(
      `${API_URL}/api/v1/agency/admin/branch${query.toString() ? `?${query.toString()}` : ""}`,
      {
        headers,
        cache: 'no-store',
      }
    );
    
    if (!response.ok) {
      throw new Error(`Failed to fetch branches: ${response.status}`);
    }
    
    const data = await response.json();
    return data.data || data;
  } catch (error) {
    console.error('Error fetching branches:', error);
    throw error;
  }
}
