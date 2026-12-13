declare module 'ff-embedded-bank-lab' {
  export const readExample: undefined | ((source:'bank'|'card', day:string) => Promise<import('../../src/domain/bankReview').BankMovement[]>);
}
