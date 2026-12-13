declare module 'ff-embedded-bank-lab' {
  export const notificationProbe: undefined | { read(day:string):Promise<import('../../src/domain/bankReview').BankMovement[]>; cancel():void };
  export const readExample: undefined | ((source:'bank'|'card', day:string) => Promise<import('../../src/domain/bankReview').BankMovement[]>);
}
