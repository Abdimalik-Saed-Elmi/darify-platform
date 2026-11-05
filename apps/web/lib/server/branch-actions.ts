'use server';

import { API_URL } from '../config';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { Branch } from './branch-service';

export type CreateBranchInput = {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  country?: string;
  managerName: string;
  managerEmail: string;
  managerPassword: string;
  isActive?: boolean;
};

export async function createBranchAction(data: CreateBranchInput): Promise<Branch> {
  try {
    const cookieStore = await cookies();
    const authToken = cookieStore.get('auth_token');
    
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    if (authToken) {
      headers['Authorization'] = `Bearer ${authToken.value}`;
    }
    
    // Transform the data to match backend expectations
    const transformedData = {
      name: data.name,
      phone: data.phone || null,
      email: data.email || null,
      address: data.address || null,
      city: data.city || null,
      country: data.country || null,
      isActive: data.isActive ?? true,
      branchManager: {
        name: data.managerName,
        email: data.managerEmail,
        password: data.managerPassword,
        phone: data.phone || undefined,
      }
    };
    
    const response = await fetch(`${API_URL}/api/v1/agency/admin/branch`, {
      method: 'POST',
      headers,
      body: JSON.stringify(transformedData),
      cache: 'no-store',
    });
    
    if (!response.ok) {
      // Try to get error details from response
      let errorMessage = `Failed to create branch: ${response.status}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {
        // Unable to parse error as JSON, use default error message
      }
      throw new Error(errorMessage);
    }
    
    const result = await response.json();
    
    // Revalidate the branches path to refresh data
    revalidatePath('/dashboard/agency/superAdmin/branch');
    
    return result.data || result;
  } catch (error) {
    console.error('Error creating branch:', error);
    throw error;
  }
}
