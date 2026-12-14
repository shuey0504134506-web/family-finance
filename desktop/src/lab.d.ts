declare module 'ff-embedded-bank-lab' {
  type Id = import('../../src/domain/caspionProviders').CaspionId;
  export const replayIds: readonly Id[];
  export const readExample: undefined | ((source:Id, day:string) => Promise<import('../../src/domain/bankReview').BankMovement[]>);
}
