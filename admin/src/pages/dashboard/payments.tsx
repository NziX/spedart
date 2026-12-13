import { DashboardLayout } from "@/components/layouts/DashboardLayout";
import TableWrapper from "@/components/tables/TableWrapper";
import React, { useState } from "react";
import { Column } from "@/components/tables/Table";
import { EPaymentStatus, Payment } from "@/types";
import { Button, Modal, Text, Group } from "@mantine/core";
import { Badge } from "@/components/ui/badge";
import { notifications } from "@mantine/notifications";
import useSWR from "swr";
import axios from "@/lib/axios.config";

const columns: Column<Payment>[] = [
	{
		title: "Full Names",
		key: "providedBy.name",
		Element: ({ row }) =>
			row.providedBy?.name ||
			(row.artist
				? row.artist.stageName || `${row.artist.firstName} ${row.artist.lastName}`
				: row.admin?.username || "—"),
	},
	{
		title: "Phone Number",
		key: "providedBy.phoneNumber",
		Element: ({ row }) =>
			row.providedBy?.phoneNumber || row.artist?.phoneNumber || "—",
	},
	{
		title: "Amount",
		key: "amount",
		Element: ({ row }) => (
			<span>
				{row.currency} {row.amount}
			</span>
		),
	},
	{
		title: "Payment Type",
		key: "type",
	},
	{
		title: "Status",
		key: "status",
		Element: ({ row }) => (
			<Badge color={row.status === EPaymentStatus.PAID ? "green" : "red"}>
				{row.status}
			</Badge>
		),
	},
	{
		title: "Date",
		key: "date",
		Element: ({ row }) => (
			<span>{`${row.createdAt?.split("T")[0]} ${
				row.createdAt?.split("T")[1]?.split(".")[0]
			}`}</span>
		),
	},
];

export default function Payments() {
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [resetting, setResetting] = useState(false);
	const [cleaningUnreal, setCleaningUnreal] = useState(false);

	const {
		data: payments,
		error,
		mutate,
		isLoading: loadingPayments,
	} = useSWR("/supports", async (url) => {
		const { data } = await axios.get(url);
		return data?.supports;
	});

	const handleCleanupUnreal = async () => {
		setCleaningUnreal(true);
		try {
			const res = await axios.delete("/supports/admin-cleanup-unreal");
			notifications.show({
				title: "Unreal Supporters Removed",
				message:
					res.data?.message ||
					"Removed all unpaid/unreal supporter records.",
				color: "green",
			});
			mutate();
		} catch (err: any) {
			notifications.show({
				title: "Cleanup Failed",
				message:
					err?.response?.data?.message || "Failed to remove unreal supporters.",
				color: "red",
			});
		} finally {
			setCleaningUnreal(false);
		}
	};

	const handleResetAllPayments = async () => {
		setResetting(true);
		try {
			const res = await axios.post("/supports/admin-reset-payments");
			notifications.show({
				title: "Payments Reset",
				message:
					res.data?.message ||
					"All payments and balances have been reset to 0.",
				color: "green",
			});
			setConfirmOpen(false);
			mutate();
		} catch (err: any) {
			notifications.show({
				title: "Reset Failed",
				message:
					err?.response?.data?.message || "Failed to reset payments.",
				color: "red",
			});
		} finally {
			setResetting(false);
		}
	};

	return (
		<DashboardLayout>
			<div className="mb-4 flex flex-wrap gap-2 justify-end">
				<Button
					color="orange"
					variant="outline"
					loading={cleaningUnreal}
					onClick={handleCleanupUnreal}
				>
					Remove Unreal Supporters
				</Button>
				<Button
					color="red"
					variant="filled"
					onClick={() => setConfirmOpen(true)}
				>
					Reset All Payments to 0
				</Button>
			</div>

			<Modal
				opened={confirmOpen}
				onClose={() => !resetting && setConfirmOpen(false)}
				title="Reset All Payments to 0"
				centered
			>
				<Text size="sm" mb="md">
					This will permanently delete all existing payment records and reset all
					artist and platform balances to 0 RWF. Everyone will need to pay again
					to listen to any song. Are you sure you want to continue?
				</Text>
				<Group justify="flex-end">
					<Button
						variant="default"
						onClick={() => setConfirmOpen(false)}
						disabled={resetting}
					>
						Cancel
					</Button>
					<Button
						color="red"
						loading={resetting}
						onClick={handleResetAllPayments}
					>
						Confirm Reset to 0
					</Button>
				</Group>
			</Modal>

			<TableWrapper
				title="Payments"
				description="All payments made on the platform, either support or song purchase"
				columns={columns}
				data={payments}
				loading={loadingPayments}
			/>
		</DashboardLayout>
	);
}
