import { exec } from 'dugite';
import { syncPreflightCheck } from './commitAndSync';
import { defaultGitInfo as defaultDefaultGitInfo } from './defaultGitInfo';
import { CantForcePullError, SyncParameterMissingError } from './errors';
import { getDefaultBranchName, getRemoteName, getSyncState } from './inspect';
import { GitStep, IGitUserInfos, ILogger } from './interface';
import { configureRemote, remoteAuthentication, withoutRemoteCredentials } from './remote';
import { fetchRemote } from './sync';
import { toGitStringResult } from './utils';

export interface IForcePullOptions {
  /** Optional fallback of userInfo. If some info is missing in userInfo, will use defaultGitInfo instead. */
  defaultGitInfo?: typeof defaultDefaultGitInfo;
  /** wiki folder path, can be relative */
  dir: string;
  logger?: ILogger;
  /** the storage service url we are sync to, for example your github repo url
   * When empty, and commitOnly===true, it means we just want commit, without sync
   */
  remoteUrl?: string;
  /** user info used in the commit message
   * When empty, and commitOnly===true, it means we just want commit, without sync
   */
  userInfo?: IGitUserInfos;
}

/**
 * Ignore all local changes, force reset local to remote.
 * This is usually used in readonly blog, that will fetch content from a remote repo. And you can push content to the remote repo, let the blog update.
 */
export async function forcePull(options: IForcePullOptions) {
  const { dir, logger, defaultGitInfo = defaultDefaultGitInfo, userInfo, remoteUrl: inputRemoteUrl } = options;
  const { gitUserName, branch } = userInfo ?? defaultGitInfo;
  const { accessToken } = userInfo ?? {};
  const defaultBranchName = (await getDefaultBranchName(dir)) ?? branch;
  const remoteName = await getRemoteName(dir, defaultBranchName);

  if (accessToken === '' || accessToken === undefined) {
    throw new SyncParameterMissingError('accessToken');
  }
  if (inputRemoteUrl === '' || inputRemoteUrl === undefined) {
    throw new SyncParameterMissingError('remoteUrl');
  }
  const remoteUrl = withoutRemoteCredentials(inputRemoteUrl);

  const logProgress = (step: GitStep): unknown =>
    logger?.info(step, {
      functionName: 'forcePull',
      step,
      dir,
      remoteUrl,
      branch: defaultBranchName,
    });
  const logDebug = (message: string, step: GitStep): unknown =>
    logger?.debug(message, {
      functionName: 'forcePull',
      step,
      dir,
      remoteUrl,
      branch: defaultBranchName,
    });

  logProgress(GitStep.StartForcePull);
  logDebug(`Do preflight Check before force pull in dir ${dir}`, GitStep.StartForcePull);
  // preflight check
  await syncPreflightCheck({
    dir,
    logger,
    logProgress,
    logDebug,
    defaultGitInfo,
    userInfo,
  });
  logProgress(GitStep.StartConfiguringGithubRemoteRepository);
  try {
    await configureRemote(dir, remoteName, remoteUrl);
    logProgress(GitStep.StartFetchingFromGithubRemote);
    logDebug(`Fetching from remote ${remoteName} branch ${defaultBranchName}`, GitStep.StartFetchingFromGithubRemote);
    await fetchRemote(dir, remoteName, defaultBranchName, logger, remoteAuthentication(remoteUrl, gitUserName, accessToken));
    const syncState = await getSyncState(dir, defaultBranchName, remoteName, logger);
    logDebug(`syncState in dir ${dir} is ${syncState}`, GitStep.StartFetchingFromGithubRemote);
    if (syncState === 'equal') {
      // if there is no new commit in remote (and nothing messy in local), we don't need to pull.
      logProgress(GitStep.SkipForcePull);
      return;
    }
    logProgress(GitStep.StartResettingLocalToRemote);
    await hardResetLocalToRemote(dir, defaultBranchName, remoteName);
    logProgress(GitStep.FinishForcePull);
  } catch (error) {
    if (error instanceof CantForcePullError) {
      throw error;
    } else {
      throw new CantForcePullError(`${(error as Error).message} ${(error as Error).stack ?? ''}`);
    }
  }
}

/**
 * Internal method used by forcePull, does the `reset --hard`.
 */
export async function hardResetLocalToRemote(dir: string, branch: string, remoteName: string) {
  const { exitCode, stderr } = toGitStringResult(await exec(['reset', '--hard', `${remoteName}/${branch}`], dir));
  if (exitCode !== 0) {
    throw new CantForcePullError(`${remoteName}/${branch} ${stderr}`);
  }
}
