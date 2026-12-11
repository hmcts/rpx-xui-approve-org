import { AxiosPromise } from 'axios';
import { Response, Router } from 'express';
import { createHash } from 'node:crypto';
import { getConfigValue } from '../configuration';
import { SERVICES_RD_PROFESSIONAL_API_PATH } from '../configuration/references';
import * as log4jui from '../lib/log4jui';
import { objectContainsOnlySafeCharacters } from '../lib/util';
import { EnhancedRequest } from '../models/enhanced-request.interface';

const logger = log4jui.getLogger('return');
const organisationTextCollator = new Intl.Collator('en-GB', { sensitivity: 'base' });
const activeScanTimeoutMs = 25_000;
const activeSortCacheTtlMs = 60_000;
const activeSortCacheLimit = 10;
const activeSortCache = new Map<string, ActiveOrganisationCacheEntry>();

interface OrganisationSort {
  field: 'name' | 'dateReceived' | 'dateApproved' | 'status';
  direction: 1 | -1;
}

interface OrganisationSortRow {
  name?: string;
  dateReceived?: string;
  dateApproved?: string;
  status?: string;
  organisationIdentifier?: string;
}

interface ActiveOrganisationCacheEntry {
  organisations: Promise<OrganisationSortRow[]>;
  expiresAt: number;
  sorted?: { criteria: string; organisations: OrganisationSortRow[] };
}

/**
 * Handle Get Organisation Route
 *
 * The response object from PRD is different based on the request object.
 * In case of more than 1 organisation then we get {organisations: [{org1}, {org2}]}
 * In case of just 1 org then we get {org1}
 *
 * @param req
 * @param res - {organisations: [{org1}, {org2}]} OR {org1}
 * @param next
 */
async function handleGetOrganisationsRoute(req: EnhancedRequest, res: Response) {
  // if a search_filter is passed in the request it means we need to load the paged organisations list, filtered by the status
  if (req.query.search_filter) {
    handleOrganisationPagingRoute(req, res);
  } else {
    // used to load either an individual organisation or organisation user
    try {
      const version = req.query.version ? req.query.version as string : undefined;
      const organisationsUri = getOrganisationUri(req.query.status, req.query.organisationId, req.query.usersOrgId, req.query.page, version);
      console.log(organisationsUri, 'organisationUrl');
      const response = await req.http.get(organisationsUri);
      if (response.data.organisations) {
        if (!objectContainsOnlySafeCharacters(response.data.organisations)) {
          return res.status(400).send('Invalid organisation received');
        }
        res.send(response.data.organisations);
      } else {
        if (!objectContainsOnlySafeCharacters(response.data)) {
          return res.status(400).send('Invalid organisation received');
        }
        res.send(response.data);
      }
    } catch (error) {
      console.log(JSON.stringify(error.message));
      logError(res, error);
    }
  }
}

/**
 * Handle Post Organisation Route (used in Paging)
 *
 * The response object from PRD is different based on the request object.
 * In case of more than 1 organisation then we get {organisations: [{org1}, {org2}]}
 * In case of just 1 org then we get {org1}
 *
 * @param req
 * @param res - {organisations: [{org1}, {org2}]} OR {org1}
 * @param next
 */
async function handleOrganisationPagingRoute(req: EnhancedRequest, res: Response) {
  try {
    let responseData = null;
    const status = req.query.status;
    const { search_filter: searchFilter, pagination_parameters: pagination, sorting_parameters: sorting } = req.body.searchRequest;
    const organisationSort = getOrganisationSort(status, sorting);
    // Note: search_filter is not a parameter for the API, we handle filtering ourselves
    if (!searchFilter && !organisationSort) {
      const organisationsUri = getOrganisationPagingUri(status, pagination.page_number, pagination.page_size);
      const response = await req.http.get(organisationsUri);
      const organisationsList = response.data.organisations;
      responseData = response && response.data && response.data.organisations ?
        { organisations: organisationsList, total_records: response.headers.total_records } :
        { organisations: [], total_records: 0 };
    } else if (status === 'ACTIVE' && organisationSort) {
      const organisations = await getSortedActiveOrganisations(req, searchFilter, organisationSort);
      responseData = createPaginatedResponse(pagination, organisations);
    } else {
      let organisations;
      if (status === 'ACTIVE') {
        organisations = await getActiveOrganisations(req);
      } else {
        const organisationsUri = getOrganisationUri(status, null, null, null);
        const response = await req.http.get(organisationsUri);
        organisations = response?.data?.organisations ?? (organisationSort ? [] : response);
      }

      if (organisations) {
        const filteredOrganisations = filterOrganisations(organisations, searchFilter);
        const orderedOrganisations = organisationSort ? sortOrganisations(filteredOrganisations, organisationSort) : filteredOrganisations;
        responseData = createPaginatedResponse(pagination, orderedOrganisations);
      } else {
        responseData = { organisations: [], total_records: 0 };
      }
    }
    if (!objectContainsOnlySafeCharacters(responseData)) {
      return res.status(400).send('Invalid organisation list received');
    }
    res.send(responseData);
  } catch (error) {
    logError(res, error);
  }
}

function getOrganisationSort(status: unknown, sorting: unknown): OrganisationSort | undefined {
  if ((status !== 'PENDING,REVIEW' && status !== 'ACTIVE') || !Array.isArray(sorting)) {
    return;
  }

  const [sort] = sorting;
  // All rows in Active organisations have the same status, so the existing order works in both directions.
  if (status === 'ACTIVE' && sort?.sort_by === 'status') {
    return;
  }
  const dateField = status === 'ACTIVE' ? 'dateApproved' : 'dateReceived';
  if ((sort?.sort_by === 'name' || sort?.sort_by === dateField || sort?.sort_by === 'status')
    && (sort.sort_order === 'asc' || sort.sort_order === 'desc')) {
    return { field: sort.sort_by, direction: sort.sort_order === 'asc' ? 1 : -1 };
  }
}

function sortOrganisations(organisations: OrganisationSortRow[], { field, direction }: OrganisationSort): OrganisationSortRow[] {
  return [...organisations].sort((left, right) => {
    const comparison = field === 'dateReceived' || field === 'dateApproved'
      ? compareDates(left[field], right[field], direction)
      : direction * organisationTextCollator.compare(left[field] ?? '', right[field] ?? '');
    return comparison || (left.organisationIdentifier ?? '').localeCompare(right.organisationIdentifier ?? '', 'en-GB');
  });
}

function compareDates(left: string | undefined, right: string | undefined, direction: number): number {
  const leftTime = Date.parse(left ?? '');
  const rightTime = Date.parse(right ?? '');
  if (Number.isNaN(leftTime)) {
    return Number.isNaN(rightTime) ? 0 : 1;
  }
  if (Number.isNaN(rightTime)) {
    return -1;
  }
  return direction * (leftTime - rightTime);
}

async function getSortedActiveOrganisations(req: EnhancedRequest, searchFilter: string, sort: OrganisationSort): Promise<OrganisationSortRow[]> {
  const filterAndSort = (organisations: OrganisationSortRow[]) => sortOrganisations(filterOrganisations(organisations, searchFilter), sort);
  const user = req.session?.passport?.user;
  const roles = user?.userinfo?.roles;
  const token = user?.tokenset?.accessToken;
  // Match the Reference Data role and scope each dataset to the session and token.
  if (!Array.isArray(roles) || !roles.includes('prd-admin') || !req.sessionID || typeof token !== 'string' || !token) {
    return filterAndSort(await getActiveOrganisations(req));
  }

  const key = createHash('sha256').update(JSON.stringify([req.sessionID, token])).digest('hex');
  const entry = getActiveOrganisationCacheEntry(req, key);
  const organisations = await entry.organisations;
  const criteria = JSON.stringify([searchFilter || '', sort.field, sort.direction]);
  // Keep the latest ordered result so paging with the same criteria can reuse it.
  if (entry.sorted?.criteria !== criteria) {
    entry.sorted = { criteria, organisations: filterAndSort(organisations) };
  }
  return entry.sorted.organisations;
}

function getActiveOrganisationCacheEntry(req: EnhancedRequest, key: string): ActiveOrganisationCacheEntry {
  const cached = activeSortCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached;
  }

  // Share the in-flight fetch. The freshness window starts once the results are ready.
  const entry: ActiveOrganisationCacheEntry = {
    expiresAt: Date.now() + activeScanTimeoutMs,
    organisations: getActiveOrganisations(req).then((organisations) => {
      entry.expiresAt = Date.now() + activeSortCacheTtlMs;
      return organisations;
    }).catch((error) => {
      if (activeSortCache.get(key) === entry) {
        activeSortCache.delete(key);
      }
      throw error;
    })
  };
  activeSortCache.delete(key);
  activeSortCache.set(key, entry);
  if (activeSortCache.size > activeSortCacheLimit) {
    activeSortCache.delete(activeSortCache.keys().next().value);
  }
  return entry;
}

export function getActiveOrganisation(pageNumber: number, size: number, req: EnhancedRequest, signal?: AbortSignal): AxiosPromise<any> {
  const url = `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/v1/organisations?page=${pageNumber}&size=${size}&status=ACTIVE`;
  return req.http.get(url, { signal });
}

async function getActiveOrganisations(req: EnhancedRequest): Promise<OrganisationSortRow[]> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Active organisation scan timed out')), activeScanTimeoutMs);
  });

  try {
    return await Promise.race([fetchActiveOrganisations(req, controller.signal), deadline]);
  } catch (error) {
    controller.abort(error);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchActiveOrganisations(req: EnhancedRequest, signal: AbortSignal): Promise<OrganisationSortRow[]> {
  const url = `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/v1/organisations?status=ACTIVE&size=1&page=1`;
  const response = await req.http.get(url, { signal });
  signal.throwIfAborted();
  const chunkSize = 1000;
  const total_records = response.headers.total_records;
  const counts = Math.ceil(total_records / chunkSize);
  const organisationPromises = [];
  for (let i = 1; i <= counts; i++) {
    organisationPromises.push(getActiveOrganisation(i, chunkSize, req, signal));
  }
  const allActiveOrgs = [];
  const organisations = await Promise.all(organisationPromises);
  organisations.forEach((organisation) => {
    if (organisation.data.organisations) {
      organisation.data.organisations.forEach((org) => {
        allActiveOrgs.push(org);
      });
    }
  });
  return allActiveOrgs;
}

function getOrganisationUri(status, organisationId, usersOrgId, pageNumber, version = 'v1'): string {
  let url = `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/${version}/organisations`;

  if (status) {
    url = `${url}?status=${status}`;
  }
  if (organisationId) {
    url = `${url}?id=${organisationId}`;
  }
  if (usersOrgId) {
    url = `${url}/${usersOrgId}/users?size=50&page=${pageNumber}`;
  }
  return url;
}

function getOrganisationPagingUri(status, pageNumber, size): string {
  return `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/v1/organisations?page=${pageNumber}&size=${size}&status=${status}`;
}

async function handlePutOrganisationRoute(req: EnhancedRequest, res: Response) {
  if (!req.params.id) {
    res.status(400).send('Organisation id is missing');
  } else {
    try {
      const putOrganisationsUrl = `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/v1/organisations/${req.params.id}`;
      await req.http.put(putOrganisationsUrl, req.body);
      activeSortCache.clear();
      res.status(200).send();
    } catch (error) {
      console.error(error);
      const errReport = {
        apiError: error.data.message, apiStatusCode: error.status,
        message: 'handlePutOrganisationRoute error'
      };
      res.status(500).send(errReport);
    }
  }
}

/**
 * Handle Delete Organisation Route
 *
 * Request to PRD API to delete an organisation.
 *
 * @return {Promise<void>}
 */
async function handleDeleteOrganisationRoute(req: EnhancedRequest, res: Response) {
  if (!req.params.id) {
    res.status(400).send('Organisation id is missing');
  } else {
    try {
      const delOrganisationsUrl = `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/v1/organisations/${req.params.id}`;
      await req.http.delete(delOrganisationsUrl, req.body);
      activeSortCache.clear();
      res.status(200).send({ value: 'Resource deleted successfully' });
    } catch (error) {
      const statusCode = Number(error?.status) || 500;
      const errReport = {
        apiError: error?.data?.message, apiStatusCode: statusCode,
        message: 'handleDeleteOrganisationRoute error'
      };
      res.status(statusCode).send(errReport);
    }
  }
}

/**
 * Handle Get Organisation Deletable Status Route
 *
 * Request to PRD API to get the users of an active organisation. This returns an object containing an array of
 * users, with the idamStatus property for each user either ACTIVE or PENDING.
 *
 * If there is one and only one user then this is presumed to be the superuser, and if this user's status is
 * PENDING then the organisation can be deleted. In ALL other scenarios, the organisation *cannot* be deleted.
 *
 * (There is no direct PRD API call that AO users can use to check the status of a (super)user, so this is the
 * alternative.)
 */
async function handleGetOrganisationDeletableStatusRoute(req: EnhancedRequest, res: Response) {
  if (!req.params.id) {
    res.status(400).send('Organisation id is missing');
  } else {
    try {
      const getOrganisationUsersUrl =
        `${getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH)}/refdata/internal/v1/organisations/${req.params.id}/users?returnRoles=false`;
      const response = await req.http.get(getOrganisationUsersUrl);
      let organisationDeletable = false;
      // Check that the response contains a non-zero list of users
      if (response.data.users && response.data.users.length) {
        organisationDeletable = response.data.users.length === 1 && response.data.users[0].idamStatus === 'PENDING';
      }
      res.send({
        organisationDeletable
      });
    } catch (error) {
      const statusCode = Number(error?.status) || 500;
      const errReport = {
        apiError: error?.data?.message, apiStatusCode: statusCode,
        message: 'handleGetOrganisationDeletableStatusRoute error'
      };
      res.status(statusCode).send(errReport);
    }
  }
}

export function filterOrganisations(orgs: any, searchFilter: string): any[] {
  const TEXT_FIELDS_TO_CHECK = ['name', 'postCode', 'sraId', 'admin'];
  if (!orgs) {
    return [];
  }
  if (!searchFilter || searchFilter === '') {
    return orgs;
  }
  searchFilter = searchFilter.toLowerCase();
  return orgs.filter((org: any) => {
    if (org) {
      for (const field of TEXT_FIELDS_TO_CHECK) {
        if (field === 'postCode' && postCodeMatches(org, searchFilter)) {
          return true;
        } else if (textFieldMatches(org, field, searchFilter)) {
          return true;
        }
      }
      if (org.pbaNumber) {
        for (const pbaNumber of org.pbaNumber) {
          if (pbaNumber.toLowerCase().includes(searchFilter)) {
            return true;
          }
        }
      }
      if (org.dxNumber && org.dxNumber.length > 0) {
        const dxNumber = org.dxNumber[0];
        if (dxNumber) {
          const matchesDxNumber = dxNumber.dxNumber && dxNumber.dxNumber.toLowerCase().includes(searchFilter);
          const matchesDxExchange = dxNumber.dxExchange && dxNumber.dxExchange.toLowerCase().includes(searchFilter);
          return matchesDxNumber || matchesDxExchange;
        }
      }
    }
    return false;
  });
}

export function filterOrganisationsByName(orgs: any, searchFilter: string): any[] {
  if (!orgs) {
    return [];
  }
  if (!searchFilter || searchFilter === '') {
    return orgs;
  }
  const nameFilter = searchFilter.toLowerCase();
  return orgs.filter((org: any) => org && textFieldMatches(org, 'name', nameFilter));
}

export function isOrganisationNameOnlySearch(searchFilter: string): boolean {
  const value = searchFilter ? searchFilter.trim() : '';
  if (value.length < 20 || !value.includes(' ') || !/[a-z]/i.test(value)) {
    return false;
  }

  const compactValue = value.replace(/\s+/g, '');
  const looksLikePba = /^pba\d+$/i.test(compactValue);
  const looksLikeDx = /^dx[a-z0-9-]+$/i.test(compactValue);
  const looksLikeEmail = value.includes('@');
  const looksLikePostcode = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i.test(value);

  return !looksLikePba && !looksLikeDx && !looksLikeEmail && !looksLikePostcode;
}

export function postCodeMatches(org: any, filter: string): boolean {
  return org.contactInformation.map(({ postCode }) => {
    return postCode && postCode.split(' ').join('').toLowerCase();
  }).some((element) => element && element.indexOf(filter.split(' ').join('')) >= 0);
}

export function createPaginatedResponse(paginationParameters: any, filteredOrganisations: any) {
  const startIndex = (paginationParameters.page_number - 1) * paginationParameters.page_size;
  let endIndex = startIndex + paginationParameters.page_size;
  if (endIndex > filteredOrganisations.length) {
    endIndex = filteredOrganisations.length;
  }
  const organisations = filteredOrganisations.slice(startIndex, endIndex);
  return { organisations, total_records: filteredOrganisations.length };
}

export function textFieldMatches(org: any, field: string, filter: string): boolean {
  return org[field] && org[field].toLowerCase().includes(filter);
}

// Must never throw: a throw here leaves the request unanswered and the gateway reports a 504.
function logError(res: Response, error: any) {
  logger.error(`Organisations error ${error}`);
  if (error?.message) {
    logger.error(`Error message: ${error.message}`);
  }
  if (error?.stack) {
    logger.error(`Error stack: ${error.stack}`);
  }
  if (error?.code) {
    logger.error(`Error code: ${error.code}`);
  }
  const errReport = {
    // Only relay upstream API messages; internal error text stays in the server log above.
    apiError: error?.response?.data?.message ?? error?.data?.message ?? 'Organisation service request failed',
    apiStatusCode: error?.status,
    message: 'handlePostOrganisationsRoute error'
  };
  res.status(500).send(errReport);
}

export const router = Router({ mergeParams: true });

router.get('/', handleGetOrganisationsRoute);
router.post('/', handleOrganisationPagingRoute);
router.put('/:id', handlePutOrganisationRoute);
router.delete('/:id', handleDeleteOrganisationRoute);
router.get('/:id/isDeletable', handleGetOrganisationDeletableStatusRoute);

export default router;
