import { Response } from 'express';
import { getConfigValue } from '../configuration';
import { SERVICES_RD_PROFESSIONAL_API_PATH } from '../configuration/references';
import { EnhancedRequest } from '../lib/models';
import { OrganisationModel } from './models';
import { DrillDownSearch } from './models/search/index';
import * as mock from './pbaService.mock';

mock.init();

const API_PATH = getConfigValue(SERVICES_RD_PROFESSIONAL_API_PATH);
const ORGANISATIONS_URL = 'refdata/internal/v1/organisations';
const UPDATE_URL = 'pbas';
// EUI-3846: Note how similar the one below is to the one above.
const SET_STATUS_URL = 'pba/status';
const GET_STATUS_URL = 'pba';
const organisationNameCollator = new Intl.Collator('en-GB', { sensitivity: 'base' });

type PendingPbaOrganisation = OrganisationModel & { organisationName?: string };

/**
 * Gets the url for updating PBAs.
 * @param orgId The organisation ID.
 * @returns A full URL for updating PBAs.
 * e.g., .../refdata/internal/v1/organisations/12345/pbas
 */
function putUpdateUrl(orgId: string): string {
  return `${API_PATH}/${ORGANISATIONS_URL}/${orgId}/${UPDATE_URL}`;
}

/**
 * Gets the url for setting the status on PBAs.
 * @param orgId The organisation ID.
 * @returns A full URL for setting the status on PBAs.
 * e.g., .../refdata/internal/v1/organisations/12345/pba
 */
function putStatusUrl(orgId: string): string {
  return `${API_PATH}/${ORGANISATIONS_URL}/${orgId}/${SET_STATUS_URL}`;
}

/**
 * Gets the url for retrieving all PBAs with a given status.
 * @param status The status with which PBAs should be retrieved.
 * @returns A full URL for getting PBAs with a given status.
 * e.g., .../refdata/internal/v1/organisations/pba/pending
 */
function getByStatusUrl(status: string): string {
  return `${API_PATH}/${ORGANISATIONS_URL}/${GET_STATUS_URL}/${status}`;
}

/**
 * Handle Update PBA Number
 *
 * The response object from PRD is different based on the request object.
 * In case of just 1 org then we get {org1}
 *
 * @param req
 * @param res
 */
export async function handleUpdatePBARoute(req: EnhancedRequest, res: Response) {
  try {
    const { paymentAccounts, orgId } = req.body;
    await req.http.put(putUpdateUrl(orgId), { paymentAccounts });
    res.status(200).send();
  } catch (error) {
    console.error(error);
    res.status(Number(error?.status) || 500).send(error?.data);
  }
}

/**
 * Handle setting the statuses on PBA numbers.
 * @param req
 * @param res
 */
export async function handleSetStatusPBARoute(req: EnhancedRequest, res: Response) {
  try {
    const { pbaNumbers, orgId } = req.body;
    await req.http.put(putStatusUrl(orgId), { pbaNumbers });
    res.status(200).send();
    // this is for testing for QA,It will removed after QA test
    // res.status(430).send('no permission');
  } catch (error) {
    console.error(error);
    res.status(Number(error?.status) || 500).send(error?.data);
  }
}

/**
 * Handle getting all PBAs with a given status.
 * @param req
 * @param res
 */
export async function handleGetPBAsByStatusRoute(req: EnhancedRequest, res: Response) {
  try {
    const pbaStatus = req.params.status as string;
    const { status, data } = await req.http.get(getByStatusUrl(pbaStatus));
    res.status(status).send(data);
  } catch (error) {
    console.error(error);
    res.status(Number(error?.status) || 500).send(error?.data);
  }
}

/**
 * Handle getting all PBAs with a given status (pagination).
 * @param req
 * @param res
 */
export async function handlePostPBAsByStatusRoute(req: EnhancedRequest, res: Response) {
  try {
    let responseData = null;
    const pbaStatus = req.params.status as string;
    const { status, data } = await req.http.get(getByStatusUrl(pbaStatus));
    if (data) {
      const search = req.body.searchRequest;
      const filteredOrganisations = filterOrganisations(data, search.search_filter, search.drill_down_search);
      const organisations = pbaStatus?.toLowerCase() === 'pending'
        ? sortPendingPbaOrganisations(filteredOrganisations, search.sorting_parameters)
        : filteredOrganisations;
      responseData = createPaginatedResponse(search.pagination_parameters, organisations);
    } else {
      responseData = { organisations: [], total_records: 0 };
    }
    res.status(status).send(responseData);
  } catch (error) {
    console.error(error);
    res.status(Number(error?.status) || 500).send(error?.data);
  }
}

function sortPendingPbaOrganisations(organisations: PendingPbaOrganisation[], sorting: unknown): PendingPbaOrganisation[] {
  if (!Array.isArray(sorting)) {
    return organisations;
  }
  const [sort] = sorting;
  if ((sort?.sort_by !== 'organisationName' && sort?.sort_by !== 'dateReceived')
    || (sort.sort_order !== 'asc' && sort.sort_order !== 'desc')) {
    return organisations;
  }

  const direction = sort.sort_order === 'asc' ? 1 : -1;
  const compareIdentifiers = (left: PendingPbaOrganisation, right: PendingPbaOrganisation) =>
    (left.organisationIdentifier ?? '').localeCompare(right.organisationIdentifier ?? '', 'en-GB');
  if (sort.sort_by === 'organisationName') {
    return [...organisations].sort((left, right) =>
      direction * organisationNameCollator.compare(left.organisationName ?? '', right.organisationName ?? '') || compareIdentifiers(left, right));
  }

  // Match the table's earliest creation date, including its fallback to today.
  const now = Date.now();
  return organisations.map((organisation) => ({
    organisation,
    receivedDate: (organisation.pbaNumbers ?? []).reduce((earliest, pba) => {
      const created = Date.parse(pba.dateCreated);
      return created < earliest ? created : earliest;
    }, now)
  })).sort((left, right) =>
    direction * (left.receivedDate - right.receivedDate) || compareIdentifiers(left.organisation, right.organisation)
  ).map(({ organisation }) => organisation);
}

function filterOrganisations(orgs: any, searchFilter: string, drilldownFilters?: DrillDownSearch[]): any[] {
  const TEXT_FIELDS_TO_CHECK = ['organisationName', 'superUser.email'];
  if (!orgs) {
    return [];
  }
  if ((!searchFilter || searchFilter === '') && (!drilldownFilters || !drilldownFilters.length)) {
    return orgs;
  }
  searchFilter = searchFilter.toLowerCase();

  const drilldownFilterRelevent: string[] = [];
  if (drilldownFilters?.length) {
    drilldownFilterRelevent.push(...drilldownFilters.filter((x) => x.field_name === 'pbaPendings').map((y) => y.search_filter));
  }

  return orgs.filter((org: any) => {
    if (org) {
      for (const field of TEXT_FIELDS_TO_CHECK) {
        if (textFieldMatches(org, field, searchFilter) && !drilldownFilterRelevent.length) {
          return true;
        }
      }
      if (org.pbaNumbers) {
        for (const pba of org.pbaNumbers) {
          if ((searchFilter && pba.pbaNumber.toLowerCase().includes(searchFilter)) || (drilldownFilterRelevent &&
            drilldownFilterRelevent.filter((pnumber) => pba.pbaNumber.toLowerCase().includes(pnumber.toLowerCase())).length)) {
            return true;
          } else if (drilldownFilterRelevent && drilldownFilterRelevent.length) {
            return multipleFilter(org, drilldownFilterRelevent, TEXT_FIELDS_TO_CHECK);
          }
        }
      } else if (drilldownFilterRelevent.length) {
        return multipleFilter(org, drilldownFilterRelevent, TEXT_FIELDS_TO_CHECK);
      }

      if (org.superUser) {
        if ((`${org.superUser.firstName} ${org.superUser.lastName}`).toLowerCase().includes(searchFilter)) {
          return true;
        }

        if (org.superUser.email.toLowerCase().includes(searchFilter)) {
          return true;
        }
      }

      if (org.status) {
        if (org.status.toLowerCase() === searchFilter) {
          return true;
        }
      }
    }
    return false;
  });
}

function multipleFilter(org, drilldownFilterRelevent: string[], TEXT_FIELDS_TO_CHECK: string[]): boolean {
  let returnValue: boolean = false;
  drilldownFilterRelevent.forEach((searchItem) => {
    for (const field of TEXT_FIELDS_TO_CHECK) {
      if (textFieldMatches(org, field, searchItem.toLowerCase())) {
        returnValue = true;
      }
    }
  });
  return returnValue;
}

function createPaginatedResponse(paginationParameters: any, filteredOrganisations: any) {
  const startIndex = (paginationParameters.page_number - 1) * paginationParameters.page_size;
  let endIndex = startIndex + paginationParameters.page_size;
  if (endIndex > filteredOrganisations.length) {
    endIndex = filteredOrganisations.length;
  }
  const organisations = filteredOrganisations.slice(startIndex, endIndex);
  return { organisations, total_records: filteredOrganisations.length };
}

function textFieldMatches(org: any, field: string, filter: string): boolean {
  const fieldDilimation = field.split('.');
  const fieldValue = fieldDilimation.length > 1 ? org[fieldDilimation[0]]?.[fieldDilimation[1]] ?? '' : org[fieldDilimation[0]] ?? '';
  return fieldValue && fieldValue.toLowerCase().includes(filter);
}
