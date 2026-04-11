import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['logistiko_celny.*'],
    admin: ['logistiko_celny.*'],
    employee: ['logistiko_celny.view'],
  },
}

export default setup
