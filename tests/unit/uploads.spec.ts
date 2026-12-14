import { test, expect } from '@playwright/test';
import { MAX_UPLOAD_BYTES, ownUploadType, uploadPath } from '../../src/lib/uploads';

/** Big files go through Storage: only a person's own upload paths are ever read by the server. */
test.describe('Uploads over 4 MB', () => {
  const me = '782a2b8c-4626-4706-a40e-0634d87be107';
  const other = '3761fa98-a328-41b6-83b5-5fdac8703cee';
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';

  test('a path is the person, a random name and the kind of file', () => {
    expect(uploadPath(me, 'application/pdf', id)).toBe(`${me}/${id}.pdf`);
    expect(uploadPath(me, 'image/jpeg', id)).toBe(`${me}/${id}.jpg`);
  });

  test('the server reads only your own uploads, and knows their kind', () => {
    expect(ownUploadType(`${me}/${id}.pdf`, me)).toBe('application/pdf');
    expect(ownUploadType(`${me}/${id}.png`, me)).toBe('image/png');
    expect(ownUploadType(`${other}/${id}.pdf`, me)).toBeNull();
  });

  test('anything else is refused: other folders, other kinds, tricks with the path', () => {
    for (const path of [
      `${me}/${id}.exe`,
      `${me}/../${other}/${id}.pdf`,
      `${me}/${id}.pdf/x`,
      `${me}/notes.pdf`,
      `/${me}/${id}.pdf`,
      `${me}/${id}`,
      '',
      null,
      42,
    ]) {
      expect(ownUploadType(path, me)).toBeNull();
    }
  });

  test('the limit is 20 MB', () => {
    expect(MAX_UPLOAD_BYTES).toBe(20 * 1024 * 1024);
  });
});
