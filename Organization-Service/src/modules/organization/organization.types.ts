export const OrganizationStatus = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;

export type OrganizationStatus = (typeof OrganizationStatus)[keyof typeof OrganizationStatus];

export const OrganizationProvisioningStatus = {
  PENDING: 'PENDING',
  COMPLETE: 'COMPLETE',
  FAILED: 'FAILED',
} as const;

export type OrganizationProvisioningStatus =
  (typeof OrganizationProvisioningStatus)[keyof typeof OrganizationProvisioningStatus];

export interface Organization {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  provisioningStatus: OrganizationProvisioningStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateOrganizationInput {
  name: string;
  slug: string;
  initialAdministratorEmail: string;
}

export interface OrganizationMembership {
  principalUserId: string;
  organizationId: string;
  profileUserId: string;
  grantedAt: Date;
}

export interface OrganizationMembershipView extends OrganizationMembership {
  organization: Organization;
}

export interface UpdateOrganizationInput {
  name?: string;
  slug?: string;
}

export interface ListOrganizationsInput {
  page: number;
  size: number;
  name?: string;
  slug?: string;
  status?: OrganizationStatus;
  sort: OrganizationSort;
}

export interface OrganizationSort {
  field: 'name' | 'slug' | 'status' | 'createdAt' | 'updatedAt';
  direction: 'asc' | 'desc';
}

export interface OrganizationListResult {
  items: Organization[];
  total: number;
  page: number;
  size: number;
}
