export const deskPath = '/api/staff-desk'
export const leaveTypes = ['Annual','Sick','Family responsibility','Unpaid','Other'] as const
export type Recipient = {name:string,code:string,email:string}
export type DeskItem = Recipient & {
  sandboxTest?:boolean, id:string, kind:'leave'|'task'|'notice', title:string, created:string, start?:string, end?:string,
  status:'Pending'|'Approved'|'Declined'|'Withdrawn'|'Open'|'Done'|'Unread'|'Read'
}
export type Desk = {canTestAisha?:boolean,setup:string,account:string,items:DeskItem[],recipients:Recipient[]}
