import assert from 'node:assert/strict';
import test from 'node:test';
import { withPhotoPermission } from '../src/features/photoPolicy.ts';

test('권한 거부 시 카메라가 실행되지 않고 영구 거부 시 설정을 안내한다', async () => {
  for (const canAskAgain of [true, false]) {
    let launched = false;
    await assert.rejects(withPhotoPermission(async () => ({ granted: false, canAskAgain }),
      async () => { launched = true; }), canAskAgain ? /허용/ : /설정/);
    assert.equal(launched, false);
  }
});

test('권한 허용 후 사진 선택 취소를 보존한다', async () => {
  const result = await withPhotoPermission(async () => ({ granted: true, canAskAgain: true }),
    async () => ({ canceled: true }));
  assert.equal(result.canceled, true);
});
