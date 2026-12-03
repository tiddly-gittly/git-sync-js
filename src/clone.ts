import { exec } from 'dugite';
import { defaultGitInfo as defaultDefaultGitInfo } from './defaultGitInfo';
import { GitPullPushError, SyncParameterMissingError } from './errors';
import { initGitWithBranch } from './init';
import { getRemoteName } from './inspect';
import { GitStep, IGitUserInfos, ILogger } from './interface';
import { configureRemote, remoteAuthentication, withoutRemoteCredentials } from './remote';
import { toGitStringResult } from './utils';

export async function clone(options: {
  /** Optional fallback of userInfo. If some info is missing in userInfo, will use defaultGitInfo instead. */
  defaultGitInfo?: typeof defaultDefaultGitInfo;
  /** wiki folder path, can be relative, should exist before function call */
  dir: string;
  logger?: ILogger;
  /** the storage service url we are sync to, for example your github repo url */
  remoteUrl?: string;
  /** user info used in the commit message */
  userInfo?: IGitUserInfos;
}): Promise<void> {
  const { dir, remoteUrl: inputRemoteUrl, userInfo, logger, defaultGitInfo = defaultDefaultGitInfo } = options;
  const { gitUserName, branch } = userInfo ?? defaultGitInfo;
  const { accessToken } = userInfo ?? {};

  if (accessToken === '' || accessToken === undefined) {
    throw new SyncParameterMissingError('accessToken');
  }
  if (inputRemoteUrl === '' || inputRemoteUrl === undefined) {
    throw new SyncParameterMissingError('remoteUrl');
  }
  const remoteUrl = withoutRemoteCredentials(inputRemoteUrl);

  const logProgress = (step: GitStep): unknown =>
    logger?.info(step, {
      functionName: 'clone',
      step,
      dir,
      remoteUrl,
    });
  const logDebug = (message: string, step: GitStep): unknown =>
    logger?.debug(message, {
      functionName: 'clone',
      step,
      dir,
      remoteUrl,
    });

  logProgress(GitStep.PrepareCloneOnlineWiki);

  logDebug(`Running git init for clone in dir ${dir}`, GitStep.PrepareCloneOnlineWiki);
  await initGitWithBranch(dir, branch, { initialCommit: false });
  const remoteName = await getRemoteName(dir, branch);
  logDebug(`Successfully Running git init for clone in dir ${dir}`, GitStep.PrepareCloneOnlineWiki);
  logProgress(GitStep.StartConfiguringGithubRemoteRepository);
  await configureRemote(dir, remoteName, remoteUrl);
  logProgress(GitStep.StartFetchingFromGithubRemote);
  const authentication = remoteAuthentication(remoteUrl, gitUserName, accessToken);
  const { stderr, exitCode } = toGitStringResult(await exec(['pull', remoteName, `${branch}:${branch}`], dir, authentication));
  if (exitCode !== 0) {
    throw new GitPullPushError({ dir, branch, remote: remoteName, remoteUrl }, stderr);
  }
  logProgress(GitStep.SynchronizationFinish);
}
