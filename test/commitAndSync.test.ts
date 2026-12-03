import { exec } from 'dugite';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { commitAndSync, ICommitAndSyncOptions } from '../src/commitAndSync';
import { defaultGitInfo } from '../src/defaultGitInfo';
import { GitPullPushError } from '../src/errors';
import { getSyncState, SyncState } from '../src/inspect';
import { toGitStringResult } from '../src/utils';
import { dir, exampleRemoteUrl, exampleToken, gitDirectory, upstreamDir } from './constants';
import { addAnUpstream, addSomeFiles } from './utils';

describe('commitAndSync', () => {
  const getCommitAndSyncOptions = (): ICommitAndSyncOptions => ({
    dir,
    remoteUrl: upstreamDir,
    userInfo: { ...defaultGitInfo, accessToken: exampleToken },
  });

  test('syncs to an existing remote without writing the Git config', async () => {
    await addAnUpstream();
    const config = join(gitDirectory, 'config');
    const before = await readFile(config);
    const { mtimeMs } = await stat(config);
    expect(await getSyncState(dir, defaultGitInfo.branch, defaultGitInfo.remote)).toBe<SyncState>('noUpstreamOrBareUpstream');
    await addSomeFiles();
    await commitAndSync(getCommitAndSyncOptions());
    expect(await getSyncState(dir, defaultGitInfo.branch, defaultGitInfo.remote)).toBe<SyncState>('equal');
    expect(await readFile(config)).toEqual(before);
    expect((await stat(config)).mtimeMs).toBe(mtimeMs);
  });
  test('reports a failed fetch with an unchanged config even when the cached branch is equal', async () => {
    await commitAndSync(getCommitAndSyncOptions());
    const missingRepo = pathToFileURL(join(dir, 'missing-remote')).href;
    await exec(['remote', 'set-url', defaultGitInfo.remote, exampleRemoteUrl], dir);
    await exec(['config', `url.${missingRepo}.insteadOf`, exampleRemoteUrl], dir);
    const config = join(gitDirectory, 'config');
    const before = await readFile(config);
    const { mtimeMs } = await stat(config);

    expect(await getSyncState(dir, defaultGitInfo.branch, defaultGitInfo.remote)).toBe<SyncState>('equal');
    await expect(commitAndSync({ ...getCommitAndSyncOptions(), remoteUrl: exampleRemoteUrl })).rejects.toThrow(GitPullPushError);
    expect(await readFile(config)).toEqual(before);
    expect((await stat(config)).mtimeMs).toBe(mtimeMs);
  });

  test('sets committer identity correctly', async () => {
    // Add some files and commit
    await addSomeFiles();
    await commitAndSync(getCommitAndSyncOptions());

    // Verify that both author and committer are set correctly
    const logResult = toGitStringResult(
      await exec(['log', '--format=%an|%ae|%cn|%ce', '-1'], dir),
    );

    expect(logResult.exitCode).toBe(0);
    const [authorName, authorEmail, committerName, committerEmail] = logResult.stdout.trim().split('|');

    // Both author and committer should be set to the same user info
    expect(authorName).toBe(defaultGitInfo.gitUserName);
    expect(authorEmail).toBe(defaultGitInfo.email);
    expect(committerName).toBe(defaultGitInfo.gitUserName);
    expect(committerEmail).toBe(defaultGitInfo.email);
  });
});
