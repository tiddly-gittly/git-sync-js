import { exec, type IGitExecutionOptions } from 'dugite';
import { GitPullPushError } from './errors';
import { toGitStringResult } from './utils';

const httpUrl = (remoteUrl: string): URL | undefined => (/^https?:\/\//i.test(remoteUrl) ? new URL(remoteUrl) : undefined);

export function withoutRemoteCredentials(remoteUrl: string): string {
  const url = httpUrl(remoteUrl);
  if (url === undefined || (!url.username && !url.password)) {
    return remoteUrl;
  }
  url.username = '';
  url.password = '';
  return url.href;
}

export async function configureRemote(dir: string, remoteName: string, remoteUrl: string): Promise<void> {
  const { stdout } = toGitStringResult(await exec(['config', '--get-all', `remote.${remoteName}.url`], dir));
  const [currentUrl] = stdout.trimEnd().split(/\r?\n/);
  if (currentUrl === remoteUrl) {
    return;
  }
  const args = ['remote', currentUrl ? 'set-url' : 'add', '--', remoteName, remoteUrl];
  const { exitCode, stderr } = toGitStringResult(await exec(args, dir));
  if (exitCode !== 0) {
    throw new GitPullPushError({ dir, remote: remoteName, remoteUrl }, stderr);
  }
}

/** Pass the supplied GitHub token only to the Git command for this HTTPS repository. */
export function remoteAuthentication(remoteUrl: string, username: string, accessToken: string): IGitExecutionOptions | undefined {
  const url = httpUrl(remoteUrl);
  if (url?.protocol !== 'https:' || url.host !== 'github.com') {
    return undefined;
  }
  const index = Number(process.env.GIT_CONFIG_COUNT ?? 0);
  const basic = Buffer.from(`${username}:${accessToken}`).toString('base64');
  return {
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: String(index + 2),
      [`GIT_CONFIG_KEY_${index}`]: `http.${url.origin}${url.pathname}.extraHeader`,
      [`GIT_CONFIG_VALUE_${index}`]: `Authorization: Basic ${basic}`,
      [`GIT_CONFIG_KEY_${index + 1}`]: 'credential.helper',
      [`GIT_CONFIG_VALUE_${index + 1}`]: '',
    },
  };
}
