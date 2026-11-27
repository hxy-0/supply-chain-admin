import { http } from "@/utils/http";
import type { Id } from "./pms";
import type { PageResult, Result } from "./tms";

// OMS 三类单据模型：订单单据（销售订单）→ 履约单据（履约单）→ 执行单据（执行单）。

export type SalesChannel = "MANUAL" | "MINI_PROGRAM";
export type SalesStatus = "DRAFT" | "FULFILLING" | "COMPLETED" | "CANCELLED";
export const salesStatuses: Record<SalesStatus, string> = {
  DRAFT: "草稿",
  FULFILLING: "履约中",
  COMPLETED: "已完成",
  CANCELLED: "已取消"
};
export const salesChannels: Record<SalesChannel, string> = {
  MANUAL: "管理端",
  MINI_PROGRAM: "小程序"
};

export type FulfillmentStatus =
  | "PENDING" | "EXECUTING" | "COMPLETED" | "CANCELLED";
export const fulfillmentStatuses: Record<FulfillmentStatus, string> = {
  PENDING: "待执行",
  EXECUTING: "执行中",
  COMPLETED: "已完成",
  CANCELLED: "已取消"
};

export type ExecutionType = "OUTBOUND" | "DELIVERY";
export const executionTypes: Record<ExecutionType, string> = {
  OUTBOUND: "出库执行",
  DELIVERY: "配送执行"
};
export type ExecutionStatus =
  | "CREATED" | "EXECUTING" | "COMPLETED" | "CANCELLED";
export const executionStatuses: Record<ExecutionStatus, string> = {
  CREATED: "已创建",
  EXECUTING: "执行中",
  COMPLETED: "已完成",
  CANCELLED: "已取消"
};

export interface SalesOrderItemInput {
  skuId: Id;
  unit: string;
  quantity: number;
  warehouseId?: Id;
}
export interface SalesOrderItem extends SalesOrderItemInput {
  salesOrderItemId: string;
  lineNo: number;
  skuCode: string;
  goodsName: string;
  specText?: string;
  warehouseName?: string;
}
export interface SalesOrderInput {
  warehouseId: Id;
  customerName: string;
  customerPhone: string;
  receiverName: string;
  receiverPhone: string;
  receiverProvince: string;
  receiverCity: string;
  receiverDistrict?: string;
  receiverAddress: string;
  expectDeliveryTime: number;
  remark?: string;
  version?: number;
  items: SalesOrderItemInput[];
}
export interface ExecutionOrderItem {
  executionOrderItemId: string;
  lineNo: number;
  fulfillmentOrderItemId: string;
  skuId: Id;
  skuCode: string;
  goodsName: string;
  specText?: string;
  unit: string;
  quantity: number;
}
export interface ExecutionOrder {
  executionOrderId: string;
  executionOrderNo: string;
  fulfillmentOrderId: string;
  fulfillmentOrderNo: string;
  salesOrderId: string;
  salesOrderNo: string;
  executionType: ExecutionType;
  status: ExecutionStatus;
  cancelReason?: string;
  version: number;
  createTime: number;
  startTime?: number;
  completedTime?: number;
  items: ExecutionOrderItem[];
}
export interface FulfillmentOrderItem {
  fulfillmentOrderItemId: string;
  lineNo: number;
  salesOrderItemId: string;
  skuId: Id;
  skuCode: string;
  goodsName: string;
  specText?: string;
  unit: string;
  quantity: number;
  outboundQuantity: number;
  deliveredQuantity: number;
}
export interface FulfillmentOrder {
  fulfillmentOrderId: string;
  fulfillmentOrderNo: string;
  salesOrderId: string;
  salesOrderNo: string;
  warehouseId: Id;
  warehouseName: string;
  status: FulfillmentStatus;
  remark?: string;
  cancelReason?: string;
  version: number;
  createTime: number;
  dispatchedTime?: number;
  completedTime?: number;
  items: FulfillmentOrderItem[];
  executions: ExecutionOrder[];
}
export interface SalesOrder extends SalesOrderInput {
  salesOrderId: string;
  salesOrderNo: string;
  channel: SalesChannel;
  status: SalesStatus;
  warehouseName: string;
  cancelReason?: string;
  createTime: number;
  confirmedTime?: number;
  completedTime?: number;
  items: SalesOrderItem[];
  fulfillments: FulfillmentOrder[];
}

async function request<T>(
  base: string,
  method: "get" | "post",
  path: string,
  data?: object
) {
  const response = await http.request<Result<T>>(method, `/api/oms${base}${path}`, {
    data
  });
  if (response.code !== 0) throw new Error(response.message || "单据操作失败");
  return response.data;
}

export const salesApi = {
  page: (query: object) =>
    request<PageResult<SalesOrder>>("/sales-orders", "post", "/page", query),
  detail: (id: string) =>
    request<SalesOrder>("/sales-orders", "get", `/${id}`),
  create: (cmd: SalesOrderInput) =>
    request<SalesOrder>("/sales-orders", "post", "/create", cmd),
  update: (id: string, cmd: SalesOrderInput) =>
    request<SalesOrder>("/sales-orders", "post", `/${id}/update`, cmd),
  confirm: (order: SalesOrder) =>
    request<SalesOrder>("/sales-orders", "post", `/${order.salesOrderId}/confirm`, {
      version: order.version
    }),
  cancel: (order: SalesOrder, reason: string) =>
    request<SalesOrder>("/sales-orders", "post", `/${order.salesOrderId}/cancel`, {
      version: order.version,
      reason
    })
};
export const fulfillmentApi = {
  page: (query: object) =>
    request<PageResult<FulfillmentOrder>>(
      "/fulfillment-orders",
      "post",
      "/page",
      query
    ),
  detail: (id: string) =>
    request<FulfillmentOrder>("/fulfillment-orders", "get", `/${id}`),
  dispatch: (order: FulfillmentOrder) =>
    request<FulfillmentOrder>(
      "/fulfillment-orders",
      "post",
      `/${order.fulfillmentOrderId}/dispatch`,
      { version: order.version }
    ),
  cancel: (order: FulfillmentOrder, reason: string) =>
    request<FulfillmentOrder>(
      "/fulfillment-orders",
      "post",
      `/${order.fulfillmentOrderId}/cancel`,
      { version: order.version, reason }
    )
};
export const executionApi = {
  page: (query: object) =>
    request<PageResult<ExecutionOrder>>(
      "/execution-orders",
      "post",
      "/page",
      query
    ),
  detail: (id: string) =>
    request<ExecutionOrder>("/execution-orders", "get", `/${id}`),
  start: (order: ExecutionOrder) =>
    request<ExecutionOrder>(
      "/execution-orders",
      "post",
      `/${order.executionOrderId}/start`,
      { version: order.version }
    ),
  complete: (order: ExecutionOrder) =>
    request<ExecutionOrder>(
      "/execution-orders",
      "post",
      `/${order.executionOrderId}/complete`,
      { version: order.version }
    ),
  cancel: (order: ExecutionOrder, reason: string) =>
    request<ExecutionOrder>(
      "/execution-orders",
      "post",
      `/${order.executionOrderId}/cancel`,
      { version: order.version, reason }
    )
};
