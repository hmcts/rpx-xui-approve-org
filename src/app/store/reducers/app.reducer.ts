import { HttpStatusCode } from '@angular/common/http';
import { UserModel } from '../../../models/user.model';
import * as fromAction from '../actions';

export interface ErrorMessage {
  bodyText: string;
  urlText: string;
  url: string;
}

export interface GlobalError {
  header: string;
  errors: ErrorMessage [];
}

export type UserDetailsError = 'unauthenticated' | 'unavailable';

export interface AppState {
  pageTitle: string;
  userDetails: UserModel | null;
  userDetailsError: UserDetailsError | null;
  modal: {[id: string]: {isVisible?: boolean; countdown?: string}};
  loaded: boolean;
  loading: boolean;
  globalError: GlobalError;
}

export const initialState: AppState = {
  pageTitle: '',
  userDetails: null,
  userDetailsError: null,
  modal: {
    session: {
      isVisible: false,
      countdown: ''
    }
  },
  loaded: false,
  loading: false,
  globalError: null
};

export function reducer(
  state = initialState,
  action: fromAction.appActions
): AppState {
  switch (action.type) {
    case fromAction.LOGOUT: {
      return {
        ...state,
        ...initialState
      };
    }
    case fromAction.SIGNED_OUT_SUCCESS: {
      return { ...state, userDetails: null, userDetailsError: null, loaded: false, loading: false };
    }
    case fromAction.KEEP_ALIVE:
    case fromAction.GET_USER_DETAILS: {
      return { ...state, loading: true, userDetailsError: null };
    }
    case fromAction.GET_USER_DETAILS_FAIL: {
      return {
        ...state,
        userDetails: null,
        userDetailsError: action.payload.status === HttpStatusCode.Unauthorized ? 'unauthenticated' : 'unavailable',
        loaded: false,
        loading: false
      };
    }
    case fromAction.GET_USER_DETAILS_SUCCESS: {
      const userDetails = new UserModel(action.payload);
      return {
        ...state,
        userDetails,
        userDetailsError: null,
        loaded: true,
        loading: false
      };
    }
    case fromAction.SET_MODAL: {
      return {
        ...state,
        modal: { ...action.payload }
      };
    }

    case fromAction.APP_ADD_GLOBAL_ERROR: {
      return {
        ...state,
        globalError: action.payload
      };
    }

    case fromAction.APP_CLEAR_GLOBAL_ERROR: {
      return {
        ...state,
        globalError: null
      };
    }

    default:
      return state;
  }
}

export const getPageTitle = (state: AppState) => state.pageTitle;
export const getUserDetails = (state: AppState) => state.userDetails;
export const getModal = (state: AppState) => state.modal;
export const getGlobalError = (state: AppState) => state.globalError;
