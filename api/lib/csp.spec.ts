import { csp, SECURITY_POLICY } from '@hmcts/rpx-xui-node-lib';
import { expect } from '../test/shared/testSetup';
import { AO_CSP } from '../interfaces/csp-config';
import { applyCspNonce } from './csp';

describe('applyCspNonce', () => {
  const nonce = 'request-specific-nonce';

  it('resolves nonce placeholders', () => {
    const html = '<meta name="csp-nonce" content="{{cspNonce}}"><script nonce="{{cspNonce}}"></script>';

    expect(applyCspNonce(html, nonce)).to.equal(
      `<meta name="csp-nonce" content="${nonce}"><script nonce="${nonce}"></script>`
    );
  });

  it('adds the nonce to inline and Angular-generated initial scripts', () => {
    const html = [
      '<script>window.bootstrap = true;</script>',
      '<script src="polyfills.js" type="module"></script>',
      '<script src="main.js" type="module"></script>'
    ].join('');

    expect(applyCspNonce(html, nonce)).to.equal([
      `<script nonce="${nonce}">window.bootstrap = true;</script>`,
      `<script nonce="${nonce}" src="polyfills.js" type="module"></script>`,
      `<script nonce="${nonce}" src="main.js" type="module"></script>`
    ].join(''));
  });

  it('does not add a duplicate nonce', () => {
    const html = '<script NONCE="existing-nonce" src="main.js"></script>';

    expect(applyCspNonce(html, nonce)).to.equal(html);
  });

  it('adds the nonce to module preloads only', () => {
    const html = '<link rel="modulepreload" href="chunk.js"><link rel="stylesheet" href="styles.css">';

    expect(applyCspNonce(html, nonce)).to.equal(
      `<link nonce="${nonce}" rel="modulepreload" href="chunk.js"><link rel="stylesheet" href="styles.css">`
    );
  });

  it('does not rewrite style markup inside the bootstrap script', () => {
    const html = '<script nonce="{{cspNonce}}">String(html).replace(/<style/gi, `<style nonce="${n}"`);</script>';
    const result = applyCspNonce(html, nonce);

    expect(result).to.contain('String(html).replace(/<style/gi, `<style nonce="${n}"`);');
  });

  it('uses the node-lib nonce for scripts without extra script sources', () => {
    const headers: Record<string, string> = {};
    const response = {
      locals: {},
      getHeader: (name: string) => headers[name.toLowerCase()],
      removeHeader: (name: string) => delete headers[name.toLowerCase()],
      setHeader: (name: string, value: string) => {
        headers[name.toLowerCase()] = value;
      }
    };

    csp({ defaultCsp: SECURITY_POLICY, ...AO_CSP })(
      {} as any,
      response as any,
      () => undefined
    );

    const requestNonce = (response.locals as { cspNonce: string }).cspNonce;
    const policy = headers['content-security-policy'];
    const scriptDirective = policy
      .split(';')
      .find((directive) => directive.startsWith('script-src'));
    const renderedHtml = applyCspNonce(
      '<script src="main.js" type="module"></script>',
      requestNonce
    );

    expect(scriptDirective).to.contain('\'strict-dynamic\'');
    expect(scriptDirective).to.contain(`'nonce-${requestNonce}'`);
    expect(scriptDirective).not.to.contain('googletagmanager');
    expect(renderedHtml).to.contain(`nonce="${requestNonce}"`);
  });
});
