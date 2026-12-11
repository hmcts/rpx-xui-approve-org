import { expect } from '../test/shared/testSetup';
import 'mocha';
import * as sinon from 'sinon';
import { createAuthMocks } from '../test/shared/authMocks';
import { Router } from 'express';

describe('organisation/index', () => {
  let mockReq: any;
  let mockRes: any;
  let mockNext: any;
  let loggerMock: any;
  let configMock: any;

  beforeEach(() => {
    delete require.cache[require.resolve('./index')];
    delete require.cache[require.resolve('../configuration')];
    delete require.cache[require.resolve('../lib/log4jui')];

    const authMocks = createAuthMocks();
    mockReq = authMocks.req;
    mockRes = authMocks.res;
    mockNext = sinon.stub();

    loggerMock = {
      info: sinon.stub(),
      warn: sinon.stub(),
      error: sinon.stub()
    };

    configMock = {
      getConfigValue: sinon.stub().returns('https://rd-professional-api.example.com')
    };

    sinon.stub(require('../lib/log4jui'), 'getLogger').returns(loggerMock);
    sinon.stub(require('../configuration'), 'getConfigValue').callsFake(configMock.getConfigValue);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('router setup', () => {
    it('should export a router with correct routes', () => {
      const router = require('./index').default;
      expect(router).to.exist;
      expect(router.stack).to.exist;
      expect(router.stack.length).to.be.greaterThan(0);
    });

    it('should have GET route for organisations', () => {
      const router = require('./index').default;
      const getRoute = router.stack.find((layer) => layer.route && layer.route.path === '/' && layer.route.methods.get);
      expect(getRoute).to.exist;
    });

    it('should have POST route for organisation paging', () => {
      const router = require('./index').default;
      const postRoute = router.stack.find((layer) => layer.route && layer.route.path === '/' && layer.route.methods.post);
      expect(postRoute).to.exist;
    });

    it('should have PUT route for organisation update', () => {
      const router = require('./index').default;
      const putRoute = router.stack.find((layer) => layer.route && layer.route.path === '/:id' && layer.route.methods.put);
      expect(putRoute).to.exist;
    });

    it('should have DELETE route for organisation deletion', () => {
      const router = require('./index').default;
      const deleteRoute = router.stack.find((layer) => layer.route && layer.route.path === '/:id' && layer.route.methods.delete);
      expect(deleteRoute).to.exist;
    });

    it('should have GET route for deletable status', () => {
      const router = require('./index').default;
      const getDeletableRoute = router.stack.find((layer) => layer.route && layer.route.path === '/:id/isDeletable' && layer.route.methods.get);
      expect(getDeletableRoute).to.exist;
    });
  });

  describe('GET organisations route', () => {
    it('should handle individual organisation request', async () => {
      mockReq.query = { organisationId: '12345' };
      mockReq.params = {};
      const orgData = { name: 'Test Organisation', sraId: '123' };

      mockReq.http.get.resolves({ data: orgData });

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(mockReq.http.get).to.have.been.called;
      expect(mockRes.send).to.have.been.calledWith(orgData);
    });

    it('should handle multiple organisations response', async () => {
      mockReq.query = { status: 'ACTIVE' };
      mockReq.params = {};
      const orgList = [
        { name: 'Org 1', sraId: '123' },
        { name: 'Org 2', sraId: '456' }
      ];

      mockReq.http.get.resolves({
        data: { organisations: orgList }
      });

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(mockRes.send).to.have.been.calledWith(orgList);
    });

    it('should handle API errors gracefully', async () => {
      mockReq.query = { organisationId: '12345' };
      mockReq.params = {};
      const error = new Error('API Error') as any;
      error.status = 500;
      error.data = { message: 'Internal server error' };

      mockReq.http.get.rejects(error);

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(mockRes.status).to.have.been.calledWith(500);
    });

    it('should handle search_filter query parameter', async () => {
      mockReq.query = { search_filter: 'test' };
      mockReq.body = {
        searchRequest: {
          search_filter: 'test',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };

      const orgList = [{ name: 'Test Org', sraId: '123' }];
      mockReq.http.get.resolves({
        data: { organisations: orgList },
        headers: { total_records: '1' }
      });

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(mockRes.send).to.have.been.called;
    });

    it('should handle version parameter', async () => {
      mockReq.query = { version: 'v2', status: 'ACTIVE' };
      mockReq.params = {};
      const orgData = { name: 'Test Organisation', sraId: '123' };

      mockReq.http.get.resolves({ data: orgData });

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(mockReq.http.get).to.have.been.calledWith(sinon.match(/v2/));
      expect(mockRes.send).to.have.been.calledWith(orgData);
    });

    it('should handle usersOrgId parameter', async () => {
      mockReq.query = { usersOrgId: '12345', page: '1' };
      mockReq.params = {};
      const userData = { users: [{ name: 'Test User' }] };

      mockReq.http.get.resolves({ data: userData });

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(mockReq.http.get).to.have.been.calledWith(sinon.match(/12345\/users/));
      expect(mockRes.send).to.have.been.calledWith(userData);
    });

    it('should handle console.log for organisationUrl', async () => {
      const consoleSpy = sinon.spy(console, 'log');
      mockReq.query = { status: 'ACTIVE' };
      mockReq.params = {};
      const orgData = { name: 'Test Organisation' };

      mockReq.http.get.resolves({ data: orgData });

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(consoleSpy).to.have.been.called;
      consoleSpy.restore();
    });

    it('should handle console.log for error message', async () => {
      const consoleSpy = sinon.spy(console, 'log');
      mockReq.query = { organisationId: '12345' };
      mockReq.params = {};
      const error = new Error('Test Error') as any;
      error.status = 500;
      error.data = { message: 'Test error message' };

      mockReq.http.get.rejects(error);

      const router = require('./index').default;
      const getHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.get
      ).route.stack[0].handle;

      await getHandler(mockReq, mockRes, mockNext);

      expect(consoleSpy).to.have.been.called;
      consoleSpy.restore();
    });
  });

  describe('POST organisations route (paging)', () => {
    beforeEach(() => {
      mockReq.body = {
        searchRequest: {
          search_filter: '',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'PENDING' };
      mockReq.params = {};
    });

    it('should handle pagination without search filter', async () => {
      const orgList = [
        { name: 'Org 1', status: 'PENDING' },
        { name: 'Org 2', status: 'PENDING' }
      ];

      mockReq.http.get.resolves({
        data: { organisations: orgList },
        headers: { total_records: '20' }
      });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.calledWith({
        organisations: orgList,
        total_records: '20'
      });
    });

    describe('sorting New registrations', () => {
      const registrations = [
        { organisationIdentifier: 'REG04', name: 'zulu Firm', dateReceived: '2025-01-03T09:00:00Z', status: 'REVIEW' },
        { organisationIdentifier: 'REG03', name: 'Beta Firm', status: 'PENDING' },
        { organisationIdentifier: 'REG02', name: 'alpha Firm', dateReceived: '2025-01-02T09:00:00Z', status: 'PENDING' },
        { organisationIdentifier: 'REG01', name: 'Alpha Firm', dateReceived: '2025-01-02T10:00:00+01:00', status: 'REVIEW' }
      ];

      const sortCases = [
        { field: 'name', direction: 'asc', order: ['REG01', 'REG02', 'REG03', 'REG04'] },
        { field: 'name', direction: 'desc', order: ['REG04', 'REG03', 'REG01', 'REG02'] },
        { field: 'dateReceived', direction: 'asc', order: ['REG01', 'REG02', 'REG04', 'REG03'] },
        { field: 'dateReceived', direction: 'desc', order: ['REG04', 'REG01', 'REG02', 'REG03'] },
        { field: 'status', direction: 'asc', order: ['REG02', 'REG03', 'REG01', 'REG04'] },
        { field: 'status', direction: 'desc', order: ['REG01', 'REG04', 'REG02', 'REG03'] }
      ];

      for (const { field, direction, order } of sortCases) {
        it(`should sort the complete list by ${field} ${direction} before paginating`, async () => {
          mockReq.query = { status: 'PENDING,REVIEW' };
          const search = mockReq.body.searchRequest;
          search.sorting_parameters = [{ sort_by: field, sort_order: direction }];
          search.pagination_parameters.page_size = 2;
          mockReq.http.get.resolves({ data: { organisations: registrations } });
          const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

          for (const page of [1, 2]) {
            search.pagination_parameters.page_number = page;
            await postHandler(mockReq, mockRes);

            expect(mockReq.http.get.lastCall.args[0]).to.equal(
              'https://rd-professional-api.example.com/refdata/internal/v1/organisations?status=PENDING,REVIEW'
            );
            const result = mockRes.send.lastCall.args[0];
            expect(result.total_records).to.equal(4);
            expect(result.organisations.map(({ organisationIdentifier }) => organisationIdentifier)).to.deep.equal(
              order.slice((page - 1) * 2, page * 2)
            );
          }
        });
      }

      it('should retain the search filter when sorting', async () => {
        mockReq.query = { status: 'PENDING,REVIEW' };
        const search = mockReq.body.searchRequest;
        search.search_filter = 'alpha';
        search.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
        const organisations = registrations.map((registration) => ({ ...registration, contactInformation: [] }));
        mockReq.http.get.resolves({ data: { organisations } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        await postHandler(mockReq, mockRes);

        expect(mockRes.send).to.have.been.calledWith({
          organisations: [organisations[3], organisations[2]],
          total_records: 2
        });
      });
    });

    describe('sorting Active organisations', () => {
      const upstreamUrl = 'https://rd-professional-api.example.com/refdata/internal/v1/organisations';
      const firstChunk = Array.from({ length: 1000 }, (_, index) => ({
        organisationIdentifier: `ORG${String(index).padStart(4, '0')}`,
        name: 'Example firm',
        dateApproved: '2025-01-01T09:00:00Z',
        dateReceived: '2024-02-01T09:00:00Z',
        status: 'ACTIVE'
      }));

      beforeEach(() => {
        mockReq.query = { status: 'ACTIVE' };
        mockReq.sessionID = 'active-sort-session';
        mockReq.session.passport.user = { userinfo: { roles: ['prd-admin'] }, tokenset: { accessToken: 'active-sort-token' } };
      });

      it('should sort by Date approved across upstream pages and reuse the sorted results for the next page', async () => {
        const search = mockReq.body.searchRequest;
        search.sorting_parameters = [{ sort_by: 'dateApproved', sort_order: 'desc' }];
        const newest = {
          ...firstChunk[0],
          organisationIdentifier: 'ORG1000',
          dateApproved: '2025-01-02T09:00:00Z',
          dateReceived: '2024-01-01T09:00:00Z'
        };
        mockReq.http.get.withArgs(`${upstreamUrl}?status=ACTIVE&size=1&page=1`).resolves({ headers: { total_records: '1001' } });
        mockReq.http.get.withArgs(`${upstreamUrl}?page=1&size=1000&status=ACTIVE`).resolves({ data: { organisations: firstChunk } });
        mockReq.http.get.withArgs(`${upstreamUrl}?page=2&size=1000&status=ACTIVE`).resolves({ data: { organisations: [newest] } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        await postHandler(mockReq, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: [newest, ...firstChunk.slice(0, 9)], total_records: 1001 });
        expect(mockReq.http.get.callCount).to.equal(3);

        search.pagination_parameters.page_number = 2;
        await postHandler({ ...mockReq }, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: firstChunk.slice(9, 19), total_records: 1001 });
        expect(mockReq.http.get.callCount).to.equal(3);
      });

      it('should reuse the same Active dataset when the sort or search filter changes', async () => {
        const search = mockReq.body.searchRequest;
        const newest = {
          ...firstChunk[0],
          organisationIdentifier: 'ORG1000',
          name: 'Zulu firm',
          dateApproved: '2025-01-02T09:00:00Z',
          contactInformation: []
        };
        mockReq.http.get.withArgs(`${upstreamUrl}?status=ACTIVE&size=1&page=1`).resolves({ headers: { total_records: '1001' } });
        mockReq.http.get.withArgs(`${upstreamUrl}?page=1&size=1000&status=ACTIVE`).resolves({ data: { organisations: firstChunk } });
        mockReq.http.get.withArgs(`${upstreamUrl}?page=2&size=1000&status=ACTIVE`).resolves({ data: { organisations: [newest] } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;
        const newestFirst = [newest, ...firstChunk.slice(0, 9)];

        search.sorting_parameters = [{ sort_by: 'dateApproved', sort_order: 'desc' }];
        await postHandler(mockReq, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: newestFirst, total_records: 1001 });
        expect(mockReq.http.get.callCount).to.equal(3);

        search.sorting_parameters = [{ sort_by: 'dateApproved', sort_order: 'asc' }];
        await postHandler(mockReq, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: firstChunk.slice(0, 10), total_records: 1001 });

        search.sorting_parameters = [{ sort_by: 'name', sort_order: 'desc' }];
        await postHandler(mockReq, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: newestFirst, total_records: 1001 });

        search.search_filter = 'example';
        await postHandler(mockReq, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: firstChunk.slice(0, 10), total_records: 1000 });
        expect(mockReq.http.get.callCount).to.equal(3);
      });

      it('should use the default Reference Data page and ordering for Reset with a cached sort', async () => {
        const search = mockReq.body.searchRequest;
        search.sorting_parameters = [{ sort_by: 'name', sort_order: 'desc' }];
        search.search_filter = 'example';
        search.pagination_parameters.page_number = 2;
        const defaultOrder = [{ ...firstChunk[0], name: 'Alpha', contactInformation: [] }, ...firstChunk.slice(1, 12)];
        mockReq.http.get.withArgs(`${upstreamUrl}?status=ACTIVE&size=1&page=1`).resolves({ headers: { total_records: '12' } });
        mockReq.http.get.withArgs(`${upstreamUrl}?page=1&size=1000&status=ACTIVE`).resolves({ data: { organisations: defaultOrder } });
        const defaultPageUri = `${upstreamUrl}?page=1&size=10&status=ACTIVE`;
        const defaultPage = { organisations: defaultOrder.slice(0, 10), total_records: '12' };
        mockReq.http.get.withArgs(defaultPageUri).resolves({ data: { organisations: defaultPage.organisations }, headers: { total_records: '12' } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        await postHandler(mockReq, mockRes);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: [firstChunk[11]], total_records: 11 });
        mockReq.http.get.resetHistory();
        search.search_filter = '';
        search.sorting_parameters = [{ sort_by: 'organisationId', sort_order: 'asc' }];
        search.pagination_parameters.page_number = 1;
        await postHandler(mockReq, mockRes);

        expect(mockReq.http.get).to.have.been.calledOnceWithExactly(defaultPageUri);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal(defaultPage);
      });

      it('should keep cached datasets separate by session and token', async () => {
        mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
        mockReq.http.get.resolves({ data: { organisations: [firstChunk[0]] }, headers: { total_records: '1' } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        await postHandler(mockReq, mockRes);
        expect(mockReq.http.get.callCount).to.equal(2);

        await postHandler({ ...mockReq, sessionID: 'another-session' }, mockRes);
        expect(mockReq.http.get.callCount).to.equal(4);

        mockReq.session.passport.user.tokenset.accessToken = 'refreshed-token';
        await postHandler(mockReq, mockRes);
        expect(mockReq.http.get.callCount).to.equal(6);
      });

      it('should share a pending fetch across different sorts and fetch again after the cache expires', async () => {
        const clock = sinon.useFakeTimers({ toFake: ['Date'] });
        const search = mockReq.body.searchRequest;
        search.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
        mockReq.http.get.resolves({ data: { organisations: [firstChunk[0]] }, headers: { total_records: '1' } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        const firstSort = postHandler(mockReq, mockRes);
        search.sorting_parameters = [{ sort_by: 'dateApproved', sort_order: 'desc' }];
        await Promise.all([firstSort, postHandler({ ...mockReq }, mockRes)]);
        expect(mockReq.http.get.callCount).to.equal(2);

        clock.tick(59_999);
        await postHandler(mockReq, mockRes);
        expect(mockReq.http.get.callCount).to.equal(2);

        clock.tick(1);
        await postHandler(mockReq, mockRes);
        expect(mockReq.http.get.callCount).to.equal(4);
      });

      it('should retry Reference Data after a failed fetch', async () => {
        mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
        mockReq.http.get.onFirstCall().rejects(new Error('Reference Data unavailable'));
        mockReq.http.get.resolves({ data: { organisations: [firstChunk[0]] }, headers: { total_records: '1' } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        await postHandler(mockReq, mockRes);
        expect(mockRes.status).to.have.been.calledWith(500);
        await postHandler(mockReq, mockRes);
        expect(mockReq.http.get.callCount).to.equal(3);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: [firstChunk[0]], total_records: 1 });
      });

      for (const stage of ['count', 'chunk']) {
        it(`should abort a stalled ${stage} at the scan deadline and let the next request retry`, async () => {
          const clock = sinon.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
          mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
          const countResponse = { headers: { total_records: '1' } };
          const chunkResponse = { data: { organisations: [firstChunk[0]] } };
          const countRequest = mockReq.http.get.withArgs(`${upstreamUrl}?status=ACTIVE&size=1&page=1`).resolves(countResponse);
          const chunkRequest = mockReq.http.get.withArgs(`${upstreamUrl}?page=1&size=1000&status=ACTIVE`).resolves(chunkResponse);
          let completeStalledRequest: (response: unknown) => void;
          const stalledRequest = new Promise((resolve) => {
            completeStalledRequest = resolve;
          });
          if (stage === 'count') {
            countRequest.onFirstCall().returns(stalledRequest);
          } else {
            countRequest.onFirstCall().callsFake(() => new Promise((resolve) => setTimeout(() => resolve(countResponse), 5_000)));
            chunkRequest.onFirstCall().returns(stalledRequest);
          }
          const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

          const waiting = [postHandler(mockReq, mockRes), postHandler({ ...mockReq }, mockRes)];
          clock.tick(5_000);
          await Promise.resolve();
          const signal: AbortSignal = countRequest.firstCall.args[1].signal;
          expect(countRequest.callCount).to.equal(1);
          if (stage === 'chunk') {
            expect(chunkRequest.firstCall.args[1].signal).to.equal(signal);
          }
          clock.tick(19_999);
          expect(signal.aborted).to.be.false;
          expect(mockRes.send).not.to.have.been.called;

          clock.tick(1);
          await Promise.all(waiting);
          expect(signal.aborted).to.be.true;
          expect(mockRes.status.args).to.deep.equal([[500], [500]]);

          await postHandler(mockReq, mockRes);
          expect(countRequest.callCount).to.equal(2);
          expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: [firstChunk[0]], total_records: 1 });
          const retryCallCount = mockReq.http.get.callCount;

          completeStalledRequest(stage === 'count' ? countResponse : { data: { organisations: [firstChunk[1]] } });
          await stalledRequest;
          await postHandler(mockReq, mockRes);
          expect(mockReq.http.get.callCount).to.equal(retryCallCount);
          expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: [firstChunk[0]], total_records: 1 });
          expect(clock.countTimers()).to.equal(0);
        });
      }

      for (const { method, before, after } of [
        { method: 'put', before: firstChunk.slice(0, 1), after: firstChunk.slice(0, 2) },
        { method: 'delete', before: firstChunk.slice(0, 2), after: firstChunk.slice(0, 1) }
      ]) {
        it(`should invalidate sorted results only after a successful organisation ${method}`, async () => {
          let activeOrganisations = before;
          mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
          mockReq.http.get.withArgs(`${upstreamUrl}?status=ACTIVE&size=1&page=1`).callsFake(async () => ({
            headers: { total_records: String(activeOrganisations.length) }
          }));
          mockReq.http.get.withArgs(`${upstreamUrl}?page=1&size=1000&status=ACTIVE`).callsFake(async () => ({
            data: { organisations: activeOrganisations }
          }));
          mockReq.http[method].onFirstCall().rejects({ status: 503, data: { message: 'Reference Data unavailable' } });
          mockReq.http[method].onSecondCall().callsFake(async () => {
            activeOrganisations = after;
          });
          const router = require('./index').default;
          const postHandler = router.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;
          const mutationHandler = router.stack.find((layer) => layer.route?.methods[method]).route.stack[0].handle;
          const mutationRequest = { ...mockReq, params: { id: firstChunk[1].organisationIdentifier }, body: { status: 'ACTIVE' } };

          await postHandler(mockReq, mockRes);
          expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: before, total_records: before.length });

          await mutationHandler(mutationRequest, mockRes);
          await postHandler(mockReq, mockRes);
          expect(mockReq.http.get.callCount).to.equal(2);
          expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: before, total_records: before.length });

          await mutationHandler(mutationRequest, mockRes);
          expect(mockRes.status.lastCall.args[0]).to.equal(200);
          await postHandler(mockReq, mockRes);
          expect(mockReq.http.get.callCount).to.equal(4);
          expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: after, total_records: after.length });
        });
      }

      it('should leave authorization to Reference Data for users without the prd-admin role', async () => {
        mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'dateApproved', sort_order: 'asc' }];
        mockReq.http.get.resolves({ data: { organisations: [firstChunk[0]] }, headers: { total_records: '1' } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;
        await postHandler(mockReq, mockRes);
        mockReq.http.get.resetHistory();
        mockReq.session.passport.user.userinfo.roles = ['cwd-admin'];
        mockReq.http.get.rejects({ status: 403 });

        await postHandler(mockReq, mockRes);

        expect(mockReq.http.get).to.have.been.calledOnceWith(`${upstreamUrl}?status=ACTIVE&size=1&page=1`);
      });

      it('should fetch exactly one full chunk when sorting 1000 active organisations', async () => {
        mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'name', sort_order: 'asc' }];
        mockReq.http.get.withArgs(`${upstreamUrl}?status=ACTIVE&size=1&page=1`).resolves({ headers: { total_records: '1000' } });
        mockReq.http.get.withArgs(`${upstreamUrl}?page=1&size=1000&status=ACTIVE`).resolves({ data: { organisations: firstChunk } });
        const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

        await postHandler(mockReq, mockRes);
        expect(mockReq.http.get.callCount).to.equal(2);
        expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations: firstChunk.slice(0, 10), total_records: 1000 });
      });

      for (const direction of ['asc', 'desc']) {
        it(`should use the existing paged order for equal active statuses when sorting ${direction}`, async () => {
          mockReq.body.searchRequest.sorting_parameters = [{ sort_by: 'status', sort_order: direction }];
          const organisations = firstChunk.slice(0, 10);
          mockReq.http.get.resolves({ data: { organisations }, headers: { total_records: '1000' } });
          const postHandler = require('./index').default.stack.find((layer) => layer.route?.methods.post).route.stack[0].handle;

          await postHandler(mockReq, mockRes);
          expect(mockReq.http.get).to.have.been.calledOnceWithExactly(`${upstreamUrl}?page=1&size=10&status=ACTIVE`);
          expect(mockRes.send.lastCall.args[0]).to.deep.equal({ organisations, total_records: '1000' });
        });
      }
    });

    it('should handle empty organisations response', async () => {
      mockReq.http.get.resolves({
        data: { organisations: null },
        headers: { total_records: '0' }
      });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.calledWith({
        organisations: [],
        total_records: 0
      });
    });

    it('should handle API errors in paging', async () => {
      const error = new Error('Paging API Error') as any;
      error.status = 400;
      error.data = { message: 'Bad request' };
      mockReq.http.get.rejects(error);

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(500);
    });

    it('should still respond when an upstream timeout rejects without response data', async () => {
      mockReq.body = {
        searchRequest: { search_filter: 'test', pagination_parameters: { page_number: 1, page_size: 10 } }
      };
      mockReq.query = { status: 'ACTIVE' };
      // Shape produced by errorInterceptor when PRD gives no response (e.g. a socket timeout).
      mockReq.http.get.rejects({ url: 'https://rd-professional-api.example.com', message: 'No api response' });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(500);
      expect(mockRes.send).to.have.been.calledWith(sinon.match({ apiError: 'Organisation service request failed', apiStatusCode: undefined }));
    });

    it('should still respond when an active page fetch fails during the full active scan', async () => {
      mockReq.body = {
        searchRequest: { search_filter: 'test', pagination_parameters: { page_number: 1, page_size: 10 } }
      };
      mockReq.query = { status: 'ACTIVE' };
      mockReq.http.get.onFirstCall().resolves({ headers: { total_records: 1 }, data: { organisations: [] } });
      const upstreamError = Object.assign(new Error('Upstream failure'), { status: 503, data: { message: 'Service Unavailable' } });
      mockReq.http.get.onSecondCall().rejects(upstreamError);

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(500);
      expect(mockRes.send).to.have.been.calledOnce;
      expect(mockRes.send).to.have.been.calledWith(sinon.match({ apiError: 'Service Unavailable', apiStatusCode: 503 }));
    });

    it('should prefer the upstream response message when the error wraps a response', async () => {
      const error = { status: 502, response: { data: { message: 'Bad gateway from PRD' } } };
      mockReq.http.get.rejects(error);

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(500);
      expect(mockRes.send).to.have.been.calledWith(sinon.match({ apiError: 'Bad gateway from PRD', apiStatusCode: 502 }));
    });

    it('should handle search filter with ACTIVE status', async () => {
      mockReq.body = {
        searchRequest: {
          search_filter: 'test',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'ACTIVE' };

      const orgList = [{ name: 'Test Org', status: 'ACTIVE' }];
      mockReq.http.get.onFirstCall().resolves({
        data: { organisations: [] },
        headers: { total_records: '1' }
      });
      mockReq.http.get.onSecondCall().resolves({
        data: { organisations: orgList },
        headers: { total_records: '1' }
      });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockReq.http.get.callCount).to.equal(2);
      expect(mockReq.http.get.firstCall.args[0]).to.equal(
        'https://rd-professional-api.example.com/refdata/internal/v1/organisations?status=ACTIVE&size=1&page=1'
      );
      expect(mockReq.http.get.secondCall.args[0]).to.equal(
        'https://rd-professional-api.example.com/refdata/internal/v1/organisations?page=1&size=1000&status=ACTIVE'
      );
      expect(mockRes.send).to.have.been.calledWith({
        organisations: orgList,
        total_records: 1
      });
    });

    it('should filter a full active organisation scan for ACTIVE search', async () => {
      mockReq.body = {
        searchRequest: {
          search_filter: 'matching',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'ACTIVE' };

      mockReq.http.get.onFirstCall().resolves({
        data: { organisations: [] },
        headers: { total_records: '1' }
      });
      mockReq.http.get.onSecondCall().resolves({
        data: {
          organisations: [
            { name: 'Unrelated Org', status: 'ACTIVE', contactInformation: [] },
            { name: 'Matching Org', status: 'ACTIVE', contactInformation: [] }
          ]
        },
        headers: { total_records: '1' }
      });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockReq.http.get.callCount).to.equal(2);
      expect(mockReq.http.get.firstCall.args[0]).to.equal(
        'https://rd-professional-api.example.com/refdata/internal/v1/organisations?status=ACTIVE&size=1&page=1'
      );
      expect(mockRes.send).to.have.been.calledWith({
        organisations: [{ name: 'Matching Org', status: 'ACTIVE', contactInformation: [] }],
        total_records: 1
      });
    });

    it('should search all supported organisation fields for long organisation name searches', async () => {
      const longOrganisationName = '001fcFuzqHZCE6UptKv3 EsqkclX1AU9OTRJxsGSA';
      mockReq.body = {
        searchRequest: {
          search_filter: longOrganisationName,
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'ACTIVE' };

      const matchingOrg = { name: longOrganisationName, status: 'ACTIVE', contactInformation: [] };
      const adminMatchingOrg = { name: 'Different Organisation', admin: longOrganisationName, status: 'ACTIVE', contactInformation: [] };
      mockReq.http.get.onFirstCall().resolves({
        data: { organisations: [] },
        headers: { total_records: '1' }
      });
      mockReq.http.get.onSecondCall().resolves({
        data: {
          organisations: [
            matchingOrg,
            adminMatchingOrg
          ]
        },
        headers: { total_records: '2' }
      });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockReq.http.get.callCount).to.equal(2);
      expect(mockRes.send).to.have.been.calledWith({
        organisations: [matchingOrg, adminMatchingOrg],
        total_records: 2
      });
    });

    it('should handle search filter with non-ACTIVE status', async () => {
      mockReq.body = {
        searchRequest: {
          search_filter: 'test',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'PENDING' };

      const orgList = [{ name: 'Test Org', status: 'PENDING' }];
      mockReq.http.get.resolves({
        data: { organisations: orgList }
      });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.called;
    });

    it('should handle search filter with null organisations data', async () => {
      mockReq.body = {
        searchRequest: {
          search_filter: 'test',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'PENDING' };

      mockReq.http.get.resolves(null);

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.calledWith({
        organisations: [],
        total_records: 0
      });
    });

    it('should handle search filter with response data but no organisations', async () => {
      mockReq.body = {
        searchRequest: {
          search_filter: 'test',
          pagination_parameters: {
            page_number: 1,
            page_size: 10
          }
        }
      };
      mockReq.query = { status: 'PENDING' };

      // Mock the call to return a list of organizations for filtering
      const orgList = [{ name: 'Test Org', status: 'PENDING' }];
      mockReq.http.get.resolves({ data: { organisations: orgList } });

      const router = require('./index').default;
      const postHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/' && layer.route.methods.post
      ).route.stack[0].handle;

      await postHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.called;
    });
  });

  describe('DELETE organisation route', () => {
    it('should handle organisation deletion successfully', async () => {
      mockReq.params = { id: '12345' };
      mockReq.http.delete = sinon.stub().resolves({ status: 204 });

      const router = require('./index').default;
      const deleteHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.delete
      ).route.stack[0].handle;

      await deleteHandler(mockReq, mockRes);

      expect(mockReq.http.delete).to.have.been.called;
      expect(mockRes.status).to.have.been.calledWith(200);
      expect(mockRes.send).to.have.been.calledWith({ value: 'Resource deleted successfully' });
    });

    it('should handle deletion errors', async () => {
      mockReq.params = { id: '12345' };
      const error = new Error('Deletion failed') as any;
      error.status = 409;
      error.data = { message: 'Conflict' };
      mockReq.http.delete = sinon.stub().rejects(error);

      const router = require('./index').default;
      const deleteHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.delete
      ).route.stack[0].handle;

      await deleteHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(409);
    });

    it('should handle missing organisation id', async () => {
      mockReq.params = {};

      const router = require('./index').default;
      const deleteHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.delete
      ).route.stack[0].handle;

      await deleteHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(400);
      expect(mockRes.send).to.have.been.calledWith('Organisation id is missing');
    });
  });

  describe('PUT organisation status route', () => {
    it('should update organisation status', async () => {
      mockReq.params = { id: '12345' };
      mockReq.body = { status: 'ACTIVE' };
      mockReq.http.put = sinon.stub().resolves({
        status: 200,
        data: { organisationIdentifier: '12345', status: 'ACTIVE' }
      });

      const router = require('./index').default;
      const putHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.put
      ).route.stack[0].handle;

      await putHandler(mockReq, mockRes);

      expect(mockReq.http.put).to.have.been.called;
      expect(mockRes.status).to.have.been.calledWith(200);
      expect(mockRes.send).to.have.been.called;
    });

    it('should handle status update errors', async () => {
      mockReq.params = { id: '12345' };
      mockReq.body = { status: 'ACTIVE' };
      const error = new Error('Update failed') as any;
      error.status = 400;
      error.data = { message: 'Bad request' };
      mockReq.http.put = sinon.stub().rejects(error);

      const router = require('./index').default;
      const putHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.put
      ).route.stack[0].handle;

      await putHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(500);
    });

    it('should handle missing organisation id', async () => {
      mockReq.params = {};
      mockReq.body = { status: 'ACTIVE' };

      const router = require('./index').default;
      const putHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.put
      ).route.stack[0].handle;

      await putHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(400);
      expect(mockRes.send).to.have.been.calledWith('Organisation id is missing');
    });

    it('should handle console.error in PUT route', async () => {
      const consoleSpy = sinon.spy(console, 'error');
      mockReq.params = { id: '12345' };
      mockReq.body = { status: 'ACTIVE' };
      const error = new Error('Update failed') as any;
      error.status = 400;
      error.data = { message: 'Bad request' };
      mockReq.http.put = sinon.stub().rejects(error);

      const router = require('./index').default;
      const putHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id' && layer.route.methods.put
      ).route.stack[0].handle;

      await putHandler(mockReq, mockRes);

      expect(consoleSpy).to.have.been.calledWith(error);
      consoleSpy.restore();
    });
  });

  describe('GET deletable status route', () => {
    it('should check if organisation is deletable', async () => {
      mockReq.params = { id: '12345' };
      mockReq.http.get.resolves({
        data: {
          users: [{ idamStatus: 'PENDING' }]
        }
      });

      const router = require('./index').default;
      const getDeletableHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id/isDeletable' && layer.route.methods.get
      ).route.stack[0].handle;

      await getDeletableHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.calledWith({
        organisationDeletable: true
      });
    });

    it('should return false for non-deletable organisation', async () => {
      mockReq.params = { id: '12345' };
      mockReq.http.get.resolves({
        data: {
          users: [
            { idamStatus: 'ACTIVE' },
            { idamStatus: 'PENDING' }
          ]
        }
      });

      const router = require('./index').default;
      const getDeletableHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id/isDeletable' && layer.route.methods.get
      ).route.stack[0].handle;

      await getDeletableHandler(mockReq, mockRes);

      expect(mockRes.send).to.have.been.calledWith({
        organisationDeletable: false
      });
    });

    it('should handle missing organisation id', async () => {
      mockReq.params = {};

      const router = require('./index').default;
      const getDeletableHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id/isDeletable' && layer.route.methods.get
      ).route.stack[0].handle;

      await getDeletableHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(400);
      expect(mockRes.send).to.have.been.calledWith('Organisation id is missing');
    });

    it('should handle API errors', async () => {
      mockReq.params = { id: '12345' };
      const error = new Error('API Error') as any;
      error.status = 500;
      error.data = { message: 'Internal server error' };
      mockReq.http.get.rejects(error);

      const router = require('./index').default;
      const getDeletableHandler = router.stack.find((layer: any) =>
        layer.route && layer.route.path === '/:id/isDeletable' && layer.route.methods.get
      ).route.stack[0].handle;

      await getDeletableHandler(mockReq, mockRes);

      expect(mockRes.status).to.have.been.calledWith(500);
    });
  });

  describe('Utility functions', () => {
    let filterOrganisations: any;
    let postCodeMatches: any;
    let createPaginatedResponse: any;
    let textFieldMatches: any;
    let getActiveOrganisations: any;

    beforeEach(() => {
      const orgIndex = require('./index');
      filterOrganisations = orgIndex.filterOrganisations;
      postCodeMatches = orgIndex.postCodeMatches;
      createPaginatedResponse = orgIndex.createPaginatedResponse;
      textFieldMatches = orgIndex.textFieldMatches;
      getActiveOrganisations = orgIndex.getActiveOrganisations;
    });

    describe('filterOrganisations', () => {
      it('should return empty array for null orgs', () => {
        const result = filterOrganisations(null, 'test');
        expect(result).to.deep.equal([]);
      });

      it('should return all orgs for empty search filter', () => {
        const orgs = [{ name: 'Test Org', contactInformation: [] }];
        const result = filterOrganisations(orgs, '');
        expect(result).to.deep.equal(orgs);
      });

      it('should filter by name', () => {
        const orgs = [
          { name: 'Test Organisation', contactInformation: [] },
          { name: 'Other Firm', contactInformation: [] }
        ];
        const result = filterOrganisations(orgs, 'test');
        expect(result).to.have.length(1);
        expect(result[0].name).to.equal('Test Organisation');
      });

      it('should filter by sraId', () => {
        const orgs = [
          { name: 'Org 1', sraId: '12345', contactInformation: [] },
          { name: 'Org 2', sraId: '67890', contactInformation: [] }
        ];
        const result = filterOrganisations(orgs, '123');
        expect(result).to.have.length(1);
        expect(result[0].sraId).to.equal('12345');
      });

      it('should filter by admin field', () => {
        const orgs = [
          { name: 'Org 1', admin: 'john@example.com', contactInformation: [] },
          { name: 'Org 2', admin: 'jane@example.com', contactInformation: [] }
        ];
        const result = filterOrganisations(orgs, 'john');
        expect(result).to.have.length(1);
        expect(result[0].admin).to.equal('john@example.com');
      });

      it('should filter by pbaNumber', () => {
        const orgs = [
          { name: 'Org 1', pbaNumber: ['PBA1234567'], contactInformation: [] },
          { name: 'Org 2', pbaNumber: ['PBA9876543'], contactInformation: [] }
        ];
        const result = filterOrganisations(orgs, '1234');
        expect(result).to.have.length(1);
        expect(result[0].pbaNumber[0]).to.equal('PBA1234567');
      });

      it('should filter by dxNumber', () => {
        const orgs = [
          {
            name: 'Org 1',
            dxNumber: [{ dxNumber: 'DX123456', dxExchange: 'London' }],
            contactInformation: []
          },
          {
            name: 'Org 2',
            dxNumber: [{ dxNumber: 'DX789012', dxExchange: 'Manchester' }],
            contactInformation: []
          }
        ];
        const result = filterOrganisations(orgs, '123');
        expect(result).to.have.length(1);
        expect(result[0].dxNumber[0].dxNumber).to.equal('DX123456');
      });

      it('should filter by dxExchange', () => {
        const orgs = [
          {
            name: 'Org 1',
            dxNumber: [{ dxNumber: 'DX123456', dxExchange: 'London' }],
            contactInformation: []
          },
          {
            name: 'Org 2',
            dxNumber: [{ dxNumber: 'DX789012', dxExchange: 'Manchester' }],
            contactInformation: []
          }
        ];
        const result = filterOrganisations(orgs, 'london');
        expect(result).to.have.length(1);
        expect(result[0].dxNumber[0].dxExchange).to.equal('London');
      });

      it('should handle postCode filtering', () => {
        const orgs = [
          {
            name: 'Org 1',
            contactInformation: [{ postCode: 'SW1A 1AA' }]
          },
          {
            name: 'Org 2',
            contactInformation: [{ postCode: 'M1 1AA' }]
          }
        ];
        const result = filterOrganisations(orgs, 'sw1a');
        expect(result).to.have.length(1);
        expect(result[0].contactInformation[0].postCode).to.equal('SW1A 1AA');
      });

      it('should return false for null org', () => {
        const orgs = [null, { name: 'Valid Org', contactInformation: [] }];
        const result = filterOrganisations(orgs, 'valid');
        expect(result).to.have.length(1);
        expect(result[0].name).to.equal('Valid Org');
      });

      it('should handle empty dxNumber array', () => {
        const orgs = [{ name: 'Org 1', dxNumber: [], contactInformation: [] }];
        const result = filterOrganisations(orgs, 'dx123');
        expect(result).to.have.length(0);
      });

      it('should handle dxNumber with null values', () => {
        const orgs = [{ name: 'Org 1', dxNumber: [null], contactInformation: [] }];
        const result = filterOrganisations(orgs, 'dx123');
        expect(result).to.have.length(0);
      });

      it('should handle dxNumber without dxNumber field', () => {
        const orgs = [{
          name: 'Org 1',
          dxNumber: [{ dxExchange: 'London' }],
          contactInformation: []
        }];
        const result = filterOrganisations(orgs, '123');
        expect(result).to.have.length(0);
      });

      it('should handle dxNumber without dxExchange field', () => {
        const orgs = [{
          name: 'Org 1',
          dxNumber: [{ dxNumber: 'DX123456' }],
          contactInformation: []
        }];
        const result = filterOrganisations(orgs, 'london');
        expect(result).to.have.length(0);
      });

      it('should handle empty pbaNumber array', () => {
        const orgs = [{ name: 'Org 1', pbaNumber: [], contactInformation: [] }];
        const result = filterOrganisations(orgs, 'pba123');
        expect(result).to.have.length(0);
      });

      it('should handle case insensitive search', () => {
        const orgs = [{ name: 'TEST ORGANISATION', contactInformation: [] }];
        const result = filterOrganisations(orgs, 'test');
        expect(result).to.have.length(1);
      });

      it('should handle undefined search filter', () => {
        const orgs = [{ name: 'Test Org', contactInformation: [] }];
        const result = filterOrganisations(orgs, undefined);
        expect(result).to.deep.equal(orgs);
      });
    });

    describe('postCodeMatches', () => {
      it('should match postcode with spaces removed', () => {
        const org = {
          contactInformation: [{ postCode: 'SW1A 1AA' }]
        };
        const result = postCodeMatches(org, 'sw1a1aa');
        expect(result).to.be.true;
      });

      it('should handle null postCode', () => {
        const org = {
          contactInformation: [{ postCode: null }]
        };
        const result = postCodeMatches(org, 'test');
        expect(result).to.be.false;
      });

      it('should handle empty contactInformation', () => {
        const org = {
          contactInformation: []
        };
        const result = postCodeMatches(org, 'test');
        expect(result).to.be.false;
      });

      it('should match partial postcode', () => {
        const org = {
          contactInformation: [{ postCode: 'SW1A 1AA' }]
        };
        const result = postCodeMatches(org, '1aa');
        expect(result).to.be.true;
      });
    });

    describe('createPaginatedResponse', () => {
      it('should create paginated response correctly', () => {
        const paginationParams = {
          page_number: 2,
          page_size: 2
        };
        const orgs = [
          { name: 'Org 1' },
          { name: 'Org 2' },
          { name: 'Org 3' },
          { name: 'Org 4' }
        ];
        const result = createPaginatedResponse(paginationParams, orgs);
        expect(result.organisations).to.have.length(2);
        expect(result.organisations[0].name).to.equal('Org 3');
        expect(result.total_records).to.equal(4);
      });

      it('should handle end index beyond array length', () => {
        const paginationParams = {
          page_number: 2,
          page_size: 5
        };
        const orgs = [
          { name: 'Org 1' },
          { name: 'Org 2' },
          { name: 'Org 3' }
        ];
        const result = createPaginatedResponse(paginationParams, orgs);
        expect(result.organisations).to.have.length(0);
        expect(result.total_records).to.equal(3);
      });
    });

    describe('textFieldMatches', () => {
      it('should match text field case insensitively', () => {
        const org = { name: 'Test Organisation' };
        const result = textFieldMatches(org, 'name', 'test');
        expect(result).to.be.true;
      });

      it('should return false for null field', () => {
        const org = { name: null };
        const result = textFieldMatches(org, 'name', 'test');
        expect(result).to.not.be.ok;
      });
    });
  });
});
