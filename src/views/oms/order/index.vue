<script setup lang="ts">
import { computed, ref, reactive, shallowRef, watch } from "vue";
import { useRoute } from "vue-router";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  omsApi,
  orderStatuses,
  type OmsOrder,
  type OrderStatus,
  type PurchaseFulfillment,
  type PurchaseExecution
} from "@/api/oms";
import { warehouseApi, type Warehouse } from "@/api/wms";
import { formatDateTime } from "@/utils/date";
import OrderEditDrawer from "./OrderEditDrawer.vue";
import OrderDetailDrawer from "./OrderDetailDrawer.vue";

const route = useRoute();
const orderType = computed(() =>
  route.path === "/oms/transfers" ? "TRANSFER" : "PURCHASE"
);
const title = computed(() =>
  orderType.value === "PURCHASE" ? "采购订单" : "调拨单"
);
const query = reactive({
  orderNo: "",
  status: undefined as OrderStatus | undefined,
  targetWarehouseId: undefined as string | undefined,
  pageNum: 1,
  pageSize: 20
});
const records = ref<OmsOrder[]>([]);
const total = shallowRef(0);
const loading = shallowRef(false);
const acting = shallowRef("");
const editing = shallowRef(false);
const showing = shallowRef(false);
const confirming = shallowRef(false);
const fulfillmentToConfirm = shallowRef<PurchaseFulfillment>();
const fulfillmentPlan = reactive({
  plannedPackageCount: undefined as number | undefined,
  expectPickupTime: "",
  lines: [] as {
    orderItemId: string;
    goodsName: string;
    skuCode: string;
    available: number;
    quantity: number | undefined;
  }[]
});
const selected = ref<OmsOrder>();
const warehouses = ref<Warehouse[]>([]);
const statCards = ref<{ status: OrderStatus; label: string; count: number }[]>(
  []
);
const statStatuses: OrderStatus[] = [
  "DRAFT",
  "FULFILLING",
  "COMPLETED",
  "CANCELLED"
];
let requestVersion = 0;
async function load(reset = false) {
  if (reset) query.pageNum = 1;
  const current = ++requestVersion;
  loading.value = true;
  try {
    const page = await omsApi.page({ ...query, orderType: orderType.value });
    if (current === requestVersion) {
      records.value = page.records;
      total.value = Number(page.total);
    }
  } catch (error) {
    if (current === requestVersion)
      ElMessage.error(error instanceof Error ? error.message : "订单加载失败");
  } finally {
    if (current === requestVersion) loading.value = false;
  }
}
async function loadStats() {
  const counts = await Promise.all(
    statStatuses.map(async status => {
      try {
        const page = await omsApi.page({
          orderType: orderType.value,
          status,
          pageNum: 1,
          pageSize: 1
        });
        return {
          status,
          label: orderStatuses[status],
          count: Number(page.total)
        };
      } catch {
        return { status, label: orderStatuses[status], count: 0 };
      }
    })
  );
  statCards.value = counts;
}
async function loadWarehouses() {
  try {
    warehouses.value = (
      await warehouseApi.page({ status: 0, pageNum: 1, pageSize: 100 })
    ).records;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "仓库加载失败");
  }
}
function pickStatus(status: OrderStatus | undefined) {
  query.status = query.status === status ? undefined : status;
  void load(true);
}
function reset() {
  query.orderNo = "";
  query.status = undefined;
  query.targetWarehouseId = undefined;
  void load(true);
}
async function open(order: OmsOrder, edit = false) {
  try {
    selected.value = await omsApi.detail(order.orderId);
    if (edit) editing.value = true;
    else showing.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "详情加载失败");
  }
}
function create() {
  selected.value = undefined;
  editing.value = true;
}
async function release(order: OmsOrder) {
  try {
    await ElMessageBox.confirm(
      orderType.value === "PURCHASE"
        ? "释放后将生成采购履约安排，不会下发运输；需求不可再修改。"
        : "释放后将向源仓下发出库需求，需求不可再修改。",
      "释放订单",
      { type: "warning" }
    );
    acting.value = order.orderId;
    await omsApi.release(order);
    ElMessage.success(
      orderType.value === "PURCHASE"
        ? "采购履约安排已生成"
        : "订单已释放，执行单据由后台生成"
    );
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
function openFulfillmentConfirmation(fulfillment: PurchaseFulfillment) {
  fulfillmentToConfirm.value = fulfillment;
  fulfillmentPlan.plannedPackageCount = fulfillment.plannedPackageCount;
  fulfillmentPlan.expectPickupTime = String(fulfillment.expectPickupTime);
  fulfillmentPlan.lines = fulfillment.items.map(item => ({
    orderItemId: item.orderItemId,
    goodsName: item.goodsName,
    skuCode: item.skuCode,
    available: item.quantity,
    quantity: item.quantity
  }));
  confirming.value = true;
}
async function confirmPurchaseFulfillment() {
  const fulfillment = fulfillmentToConfirm.value;
  if (!fulfillment || acting.value) return;
  const { plannedPackageCount, expectPickupTime } =
    fulfillmentPlan;
  if (!plannedPackageCount || !expectPickupTime) {
    ElMessage.warning("请填写预计托盘数和可提货时间");
    return;
  }
  const pickupTime = Number(expectPickupTime);
  const lines = fulfillmentPlan.lines.flatMap(line =>
    line.quantity
      ? [{ orderItemId: line.orderItemId, quantity: line.quantity }]
      : []
  );
  if (!lines.length) {
    ElMessage.warning("请填写至少一项本批发货数量");
    return;
  }
  try {
    acting.value = fulfillment.fulfillmentId;
    const order = await omsApi.confirmPurchaseFulfillment(fulfillment, {
      plannedPackageCount,
      expectPickupTime: pickupTime,
      lines
    });
    if (selected.value?.orderId === order.orderId) selected.value = order;
    confirming.value = false;
    ElMessage.success("已生成执行批次，正在下发运输需求和入库通知");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function reviewPurchaseShortage(fulfillment: PurchaseFulfillment, approved: boolean) {
  if (acting.value) return;
  try {
    await ElMessageBox.confirm(
      approved ? "关闭本批待确认数量，已确认的批次继续执行。" : "驳回后供应商可以继续确认订单。",
      approved ? "同意关闭未供数量" : "驳回关闭申请",
      { type: "warning" }
    );
  } catch {
    return;
  }
  if (acting.value) return;
  try {
    acting.value = fulfillment.fulfillmentId;
    const order = await omsApi.reviewPurchaseShortage(fulfillment, approved);
    if (selected.value?.orderId === order.orderId) selected.value = order;
    ElMessage.success(approved ? "未供数量已关闭" : "已驳回关闭申请");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function cancelPurchaseExecution(execution: PurchaseExecution) {
  try {
    const result = await ElMessageBox.prompt("请输入取消原因", "取消执行单", {
      inputValidator: value => Boolean(value?.trim()) || "请填写取消原因",
      inputType: "textarea"
    });
    acting.value = execution.executionId;
    selected.value = await omsApi.cancelPurchaseExecution(
      execution,
      result.value.trim()
    );
    ElMessage.success("取消申请已下发，请刷新查看运输处理结果");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function cancel(order: OmsOrder) {
  const remaining =
    order.status === "RELEASED" || order.status === "FULFILLING";
  try {
    const result = await ElMessageBox.prompt(
      remaining
        ? "请输入取消剩余采购数量的原因。请先处理已确认的执行批次。"
        : "请输入取消原因",
      remaining ? "取消剩余数量" : "取消草稿",
      {
        inputValidator: value => Boolean(value?.trim()) || "请填写取消原因",
        inputType: "textarea"
      }
    );
    acting.value = order.orderId;
    await omsApi.cancel(order, result.value.trim());
    ElMessage.success(remaining ? "剩余数量已取消" : "订单已取消");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
function originName(order: OmsOrder) {
  return orderType.value === "PURCHASE"
    ? order.supplierName
    : order.sourceWarehouseName;
}
function progress(order: OmsOrder) {
  let quantity = 0;
  let shipped = 0;
  let received = 0;
  let putaway = 0;
  for (const item of order.items) {
    quantity += item.quantity;
    shipped += item.shippedQuantity;
    received += item.receivedQuantity;
    putaway += item.putawayQuantity;
  }
  const lines = [];
  if (orderType.value === "TRANSFER") lines.push(`发运 ${shipped}/${quantity}`);
  lines.push(`实收 ${received}/${quantity}`);
  lines.push(`上架 ${putaway}/${quantity}`);
  return lines;
}
const statusTagTypes: Record<
  OrderStatus,
  "primary" | "success" | "warning" | "info" | "danger"
> = {
  DRAFT: "info",
  RELEASED: "primary",
  FULFILLING: "warning",
  COMPLETED: "success",
  CANCELLED: "danger"
};
watch(
  orderType,
  () => {
    editing.value = false;
    showing.value = false;
    confirming.value = false;
    selected.value = undefined;
    query.orderNo = "";
    query.status = undefined;
    query.targetWarehouseId = undefined;
    void load(true);
    void loadStats();
    void loadWarehouses();
  },
  { immediate: true }
);
</script>

<template>
  <div class="main">
    <div class="stats">
      <div
        v-for="card in statCards"
        :key="card.status"
        class="stat-card"
        :class="{ active: query.status === card.status }"
        @click="pickStatus(card.status)"
      >
        <p class="stat-label">{{ card.label }}</p>
        <p class="stat-count">{{ card.count }}</p>
      </div>
    </div>
    <el-card shadow="never">
      <template #header
        ><div class="header">
          <span>{{ title }}</span
          ><el-button type="primary" @click="create">新建{{ title }}</el-button>
        </div></template
      >
      <el-form inline @submit.prevent="load(true)">
        <el-form-item label="单号"
          ><el-input v-model="query.orderNo" clearable maxlength="64"
        /></el-form-item>
        <el-form-item label="状态"
          ><el-select v-model="query.status" clearable style="width: 140px"
            ><el-option
              v-for="(label, value) in orderStatuses"
              :key="value"
              :value="value"
              :label="label" /></el-select
        ></el-form-item>
        <el-form-item label="目标仓"
          ><el-select
            v-model="query.targetWarehouseId"
            clearable
            filterable
            style="width: 180px"
            ><el-option
              v-for="warehouse in warehouses"
              :key="warehouse.id"
              :value="String(warehouse.id)"
              :label="warehouse.name" /></el-select
        ></el-form-item>
        <el-button native-type="submit" type="primary">查询</el-button>
        <el-button @click="reset">重置</el-button>
      </el-form>
      <el-table v-loading="loading" :data="records" row-key="orderId">
        <el-table-column label="订单号" min-width="180"
          ><template #default="{ row }"
            ><span class="order-no">{{ row.orderNo }}</span
            ><br /><el-tag
              :type="statusTagTypes[row.status as OrderStatus]"
              size="small"
              >{{ orderStatuses[row.status as OrderStatus] }}</el-tag
            ></template
          ></el-table-column
        >
        <el-table-column label="起讫" min-width="240"
          ><template #default="{ row }">
            <p class="route-line">{{ originName(row as OmsOrder) }}</p>
            <p class="route-line">
              → {{ (row as OmsOrder).targetWarehouseName }}
            </p>
            <p class="route-contact">
              发 {{ (row as OmsOrder).senderName }} · 收
              {{ (row as OmsOrder).receiverName }}
            </p>
          </template></el-table-column
        >
        <el-table-column
          v-if="orderType === 'PURCHASE'"
          label="提货节点"
          min-width="130"
          ><template #default="{ row }">{{
            (row as OmsOrder).pickupNodeName
          }}</template></el-table-column
        >
        <el-table-column label="履约进度" min-width="150"
          ><template #default="{ row }">
            <p
              v-for="line in progress(row as OmsOrder)"
              :key="line"
              class="progress-line"
            >
              {{ line }}
            </p>
          </template></el-table-column
        >
        <el-table-column label="计划时间" min-width="180"
          ><template #default="{ row }">
            <p class="progress-line">
              提货 {{ formatDateTime((row as OmsOrder).expectPickupTime) }}
            </p>
            <p class="progress-line">
              <template v-if="orderType === 'TRANSFER'">到货 {{ formatDateTime((row as OmsOrder).expectDeliveryTime) }}</template>
            </p>
          </template></el-table-column
        >
        <el-table-column label="创建时间" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as OmsOrder).createTime)
          }}</template></el-table-column
        >
        <el-table-column label="操作" width="220" fixed="right"
          ><template #default="{ row }">
            <el-button link type="primary" @click="open(row as OmsOrder)"
              >详情</el-button
            >
            <template v-if="row.status === 'DRAFT'">
              <el-button
                link
                type="primary"
                @click="open(row as OmsOrder, true)"
                >编辑</el-button
              >
              <el-button
                link
                type="primary"
                :disabled="Boolean(acting)"
                @click="release(row as OmsOrder)"
                >释放</el-button
              >
              <el-button
                link
                type="danger"
                :disabled="Boolean(acting)"
                @click="cancel(row as OmsOrder)"
                >取消</el-button
              >
            </template>
            <template
              v-if="
                orderType === 'PURCHASE' &&
                (row.status === 'RELEASED' || row.status === 'FULFILLING')
              "
            >
              <el-button
                link
                type="danger"
                :disabled="Boolean(acting)"
                @click="cancel(row as OmsOrder)"
                >取消剩余</el-button
              >
            </template>
          </template></el-table-column
        >
      </el-table>
      <el-pagination
        v-model:current-page="query.pageNum"
        :page-size="query.pageSize"
        :total="total"
        layout="total, prev, pager, next"
        @current-change="load()"
      />
    </el-card>
    <OrderEditDrawer
      v-model="editing"
      :order-type="orderType"
      :order="selected"
      @saved="
        () => {
          load(true);
          loadStats();
        }
      "
    />
    <OrderDetailDrawer
      v-model="showing"
      :order="selected"
      @refresh="selected && open(selected)"
      @confirm-fulfillment="openFulfillmentConfirmation"
      @review-shortage="reviewPurchaseShortage"
      @cancel-execution="cancelPurchaseExecution"
    />
    <el-dialog
      v-model="confirming"
      title="确认采购履约"
      width="min(720px, 95vw)"
      :close-on-click-modal="false"
      :close-on-press-escape="!acting"
      :show-close="!acting"
    >
      <el-form
        label-width="110px"
        :disabled="Boolean(acting)"
        @submit.prevent="confirmPurchaseFulfillment"
      >
        <el-table :data="fulfillmentPlan.lines" row-key="orderItemId" border>
          <el-table-column prop="skuCode" label="SKU" />
          <el-table-column prop="goodsName" label="商品" />
          <el-table-column prop="available" label="待确认数量" width="110" />
          <el-table-column label="本批发货数量" width="160">
            <template #default="{ row }">
              <el-input-number
                v-model="row.quantity"
                :aria-label="`${row.goodsName} 本批发货数量`"
                :min="0"
                :max="row.available"
                :precision="0"
                size="small"
              />
            </template>
          </el-table-column>
        </el-table>
        <el-form-item label="预计托盘数" required>
          <el-input-number
            v-model="fulfillmentPlan.plannedPackageCount"
            :min="1"
            :max="2147483647"
            :precision="0"
          />
        </el-form-item>
        <el-form-item label="可提货时间" required>
          <el-date-picker
            v-model="fulfillmentPlan.expectPickupTime"
            type="datetime"
            format="YYYY-MM-DD HH:mm:ss"
            value-format="x"
          />
        </el-form-item>
        <el-form-item>
          <el-button @click="confirming = false">取消</el-button>
          <el-button
            type="primary"
            native-type="submit"
            :loading="Boolean(acting)"
          >
            确认并生成执行单
          </el-button>
        </el-form-item>
      </el-form>
    </el-dialog>
  </div>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.stats {
  display: flex;
  gap: 16px;
  margin-bottom: 16px;
}

.stat-card {
  flex: 1;
  padding: 16px 20px;
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  transition: border-color 0.2s;
}

.stat-card.active {
  border-color: var(--el-color-primary);
}

.stat-label {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.stat-count {
  margin: 6px 0 0;
  font-size: 24px;
  font-weight: 600;
}

.order-no {
  font-weight: 600;
}

.route-line {
  margin: 0;
  line-height: 1.6;
}

.route-contact {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.progress-line {
  margin: 0;
  line-height: 1.6;
}
</style>
