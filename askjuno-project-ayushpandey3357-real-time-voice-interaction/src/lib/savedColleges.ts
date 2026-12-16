export interface SavedCollegeListItem {
  collegeId: string;
}

/**
 * Add a saved college row to the local list immediately after the API call,
 * without waiting for a reload. Keeps the list in sync with the saved count.
 */
export function addSavedCollegeToList<T extends SavedCollegeListItem>(saved: T[], record: T): T[] {
  return saved.some((item) => item.collegeId === record.collegeId) ? saved : [record, ...saved];
}
