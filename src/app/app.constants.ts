const footerData = {
  heading: 'Help',
  email: {
    address: 'service-desk@hmcts.gov.uk',
    text: 'service-desk@hmcts.gov.uk'
  },
  phone: {
    text: '0207 633 4140'
  },
  opening: {
    text: 'Monday to Friday, 8am to 6pm (excluding public holidays)'
  }
};

const footerDataNavigation = {
  items: [
    { text: 'Accessibility', href: 'accessibility', target: '_blank' },
    { text: 'Terms and conditions', href: 'terms-and-conditions', target: '_blank' },
    { text: 'Cookies', href: 'cookies', target: '_blank' },
    { text: 'Privacy policy', href: 'privacy-policy', target: '_blank' },
    { text: 'Site map', href: 'sitemap', target: '_blank' }
  ]
};

const environmentNames = {
  aat: 'aat',
  localhost: 'localhost',
  pr: 'pr-',
  demo: 'demo',
  ithc: 'ithc',
  perftest: 'perftest',
  prod: 'prod'
};

const xuiApprovalRole = 'xui-approver-userdata';

const userRoles = [
  { role: 'pui-organisation-manager', roleType: 'manageOrganisations' },
  { role: 'pui-user-manager', roleType: 'manageUsers' },
  { role: 'pui-case-manager', roleType: 'manageCases' }
];

const ccdRoles = [
  'caseworker',
  'caseworker-divorce',
  'caseworker-divorce-solicitor',
  'caseworker-divorce-financialremedy',
  'caseworker-divorce-financialremedy-solicitor',
  'caseworker-probate',
  'caseworker-ia',
  'caseworker-probate-solicitor',
  'caseworker-publiclaw',
  'caseworker-ia-legalrep-solicitor',
  'caseworker-publiclaw-solicitor',
  'caseworker-civil-solicitor',
  'caseworker-employment',
  'caseworker-employment-legalrep-solicitor'
];

const superUserRoles = [
  'pui-organisation-manager',
  'pui-user-manager',
  'pui-case-manager',
  ...ccdRoles
];

export const errorMessageMappings = {
  1: 'A user with this email address already exists',
  2: 'Something went wrong, ensure you have entered all the fields below',
  3: 'This SRA number has already been used. Enter a different SRA number.',
  4: 'PBA number must begin with PBA and be length 10',
  5: 'PBA number already exists',
  6: 'DX exchange cant be null',
  7: 'DX number can not be null',
  8: 'Dx number can not be null',
  9: 'Sorry, there is a problem with the service. Try again later',
  10: 'This SRA number has already been used. Enter a different SRA number.',
  11: 'This PBA number has already been used. Enter a different PBA number.'
};

export const apiErrors = {
  1: 'email_address',
  2: 'Validation failed',
  3: 'sra_id_uq1',
  4: 'pbaNumber',
  5: 'pba_number',
  6: 'dx_exchange',
  7: 'dx_number',
  8: 'DxAddress',
  10: 'SRA_ID Invalid or already exists',
  11: 'PBA_NUMBER Invalid or already exists'
};

const featureNames = {
  // note this is the only place where caseworker referred to as case-worker (due to feature settings)
  caseworkerDetails: 'ao-case-worker-details',
  newRegisterOrg: 'mo-new-register-org'
};

export const navItemsArray = [
  {
    text: 'Organisations',
    href: '/pending-organisations',
    active: true,
    feature: {
      isfeatureToggleable: false,
      featureName: null
    },
    orderId: 0
  },
  {
    text: 'Staff details',
    href: '/caseworker-details',
    active: false,
    feature: {
      isfeatureToggleable: false,
      featureName: featureNames.caseworkerDetails
    },
    orderId: 1
  }
];

const roleBasedNav = {
  'prd-admin': navItemsArray[0],
  'cwd-admin': navItemsArray[1]
};

export class AppConstants {
  public static readonly NEW_TAB_ANNOUNCEMENT = '(opens in a new tab)';
  public static readonly FOOTER_DATA = footerData;
  public static readonly FOOTER_DATA_NAVIGATION = footerDataNavigation;
  public static readonly ENVIRONMENT_NAMES = environmentNames;
  public static readonly USER_ROLES = userRoles;
  public static readonly XUI_APPROVAL_ROLE = xuiApprovalRole;
  public static readonly CCD_ROLES = ccdRoles;
  public static readonly ERROR_MESSAGE_MAPPINGS = errorMessageMappings;
  public static readonly API_ERRORS = apiErrors;
  public static readonly SUPER_USER_ROLES = superUserRoles;
  public static readonly NAVITEMS = navItemsArray;
  public static readonly ROLES_BASED_NAV = roleBasedNav;
  public static readonly FEATURE_NAMES = featureNames;
}
