import { createSelector } from '@ngrx/store';

import * as fromRoot from '../reducers';
import * as fromAppFeature from '../reducers/app.reducer';

export const getAppState = createSelector(
  fromRoot.getRootAppState,
  (state: fromAppFeature.AppState) => state
);

export const getAppPageTitle = createSelector(
  getAppState,
  fromAppFeature.getPageTitle
);

export const getUser = createSelector(
  getAppState,
  fromAppFeature.getUserDetails
);

export const getUserDetailsError = createSelector(getAppState, (state) => state.userDetailsError);

export const getUserIdleTime = createSelector(
  getUser,
  (user) => user?.idleTime ?? Number.NaN
);

export const getUserTimeOut = createSelector(
  getUser,
  (user) => user?.timeout ?? Number.NaN
);

export const getModalSessionData = createSelector(
  getAppState,
  (state) => state.modal.session
);

export const getCurrentError = createSelector(
  getAppState,
  fromAppFeature.getGlobalError
);
