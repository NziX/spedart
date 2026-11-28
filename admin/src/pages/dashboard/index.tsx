import { DashboardLayout } from "@/components/layouts/DashboardLayout";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState } from "react";
import Link from "next/link";
import React from "react";
import { AudioLines, CircleDollarSign, Headphones, Loader2 } from "lucide-react";
import useSWR from "swr";
import axios from "@/lib/axios.config";
import { notifications } from "@mantine/notifications";

interface AdminIncomeSummary {
  totalInterest: number;
  withdrawnIncome: number;
  pendingWithdrawal: number;
  availableBalance: number;
  hasActivePending: boolean;
}

export default function Overview() {
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawPhone, setWithdrawPhone] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const { data: arts } = useSWR(
    "/arts/total-arts",
    async (url) => {
      const { data } = await axios.get(url);
      return data?.totalArts as number;
    }
  );

  const { data: paymemts } = useSWR(
    "/supports/total-payments",
    async (url) => {
      const { data } = await axios.get(url);
      return data?.totalPayments as number;
    }
  );

  const { data: incomeSummary, mutate: refetchIncome } = useSWR<AdminIncomeSummary>(
    "/supports/total-interest",
    async (url: string) => {
      const { data } = await axios.get(url);
      return {
        totalInterest: data?.totalInterest ?? 0,
        withdrawnIncome: data?.withdrawnIncome ?? 0,
        pendingWithdrawal: data?.pendingWithdrawal ?? 0,
        availableBalance: data?.availableBalance ?? data?.totalInterest ?? 0,
        hasActivePending: Boolean(data?.hasActivePending),
      };
    }
  );

  const { data: artists } = useSWR(
    "/artists/total-artists",
    async (url) => {
      const { data } = await axios.get(url);
      return data?.totalArtists as number;
    }
  );

  const availableBalance = Math.floor(incomeSummary?.availableBalance ?? 0);

  const openWithdrawDialog = () => {
    setWithdrawError(null);
    setWithdrawAmount(availableBalance > 0 ? String(availableBalance) : '');
    setShowWithdraw(true);
  };

  const handleWithdraw = async () => {
    setWithdrawError(null);
    const amount = Math.floor(Number(withdrawAmount));
    if (isNaN(amount) || amount < 1) {
      setWithdrawError('Please enter a valid withdrawal amount (at least 1 RWF).');
      return;
    }
    if (amount > (incomeSummary?.availableBalance ?? 0)) {
      setWithdrawError(
        `Amount exceeds available balance of RWF ${availableBalance.toLocaleString()}.`
      );
      return;
    }
    if (!withdrawPhone.trim() || withdrawPhone.trim().length < 8) {
      setWithdrawError('Please enter a valid Mobile Money phone number (e.g. 078xxxxxxx).');
      return;
    }

    setIsWithdrawing(true);
    try {
      const { data } = await axios.post('/supports/admin-withdraw', {
        amount,
        phoneNumber: withdrawPhone.trim(),
      });
      await refetchIncome();
      setShowWithdraw(false);
      setWithdrawAmount('');
      setWithdrawPhone('');
      notifications.show({
        title: data?.pending ? 'Withdrawal Initiated' : 'Withdrawal Successful',
        message: data?.message || 'Platform income withdrawal processed successfully.',
        color: data?.pending ? 'blue' : 'green',
      });
    } catch (e: any) {
      const msg =
        e?.response?.data?.message ||
        e?.message ||
        'Withdrawal failed. Please verify your Mobile Money number and available balance.';
      console.error('Admin withdrawal error:', e);
      setWithdrawError(msg);
      notifications.show({
        title: 'Withdrawal Failed',
        message: msg,
        color: 'red',
      });
    } finally {
      setIsWithdrawing(false);
    }
  };

	return (
		<DashboardLayout>
			<div>
				<div>
					<h1 className="text-xl font-semibold ">Overview</h1>
					<p className="text-gray-600">Summary of the platform</p>
				</div>
				<div className="mt-4">
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
						<StatsCard
							title="Total payments"
							value={`RWF ${paymemts?.toLocaleString() || 0}`}
							href="/dashboard/payments"
							Icon={CircleDollarSign}
						/>
						<StatsCard
							title="Total Income"
							value={`RWF ${(incomeSummary?.totalInterest ?? 0).toLocaleString()}`}
							Icon={CircleDollarSign}
						/>
						<StatsCard
							title="Total Artists"
							value={artists?.toLocaleString() || "0"}
							href="/dashboard/artists"
							Icon={Headphones}
						/>
						<StatsCard
							title="Total Arts"
							value={arts?.toLocaleString() || "0"}
							href="/dashboard/arts"
							Icon={AudioLines}
						/>
					{/* Withdraw button for admin */}
					<Card className="flex flex-col items-center justify-center gap-3 py-6 px-4">
					  <CardDescription className="text-base">Available Platform Balance</CardDescription>
					  <CardTitle className="text-green-600">
					    RWF {availableBalance.toLocaleString()}
					  </CardTitle>
					  {(incomeSummary?.withdrawnIncome ?? 0) > 0 && (
					    <p className="text-xs text-muted-foreground">
					      Withdrawn: RWF {incomeSummary?.withdrawnIncome.toLocaleString()}
					    </p>
					  )}
					  {incomeSummary?.hasActivePending && (
					    <p className="text-xs text-amber-600 font-medium">
					      A payout is currently processing...
					    </p>
					  )}
					  <Button
					    onClick={openWithdrawDialog}
					    disabled={availableBalance < 1 || incomeSummary?.hasActivePending}
					    className="gap-x-3 mt-1"
					  >
					    Withdraw
					  </Button>
					</Card>

					<Dialog open={showWithdraw} onOpenChange={(open) => !isWithdrawing && setShowWithdraw(open)}>
					  <DialogContent>
					    <DialogHeader>
					      <DialogTitle>Withdraw Platform Income</DialogTitle>
					      <DialogDescription>
					        Available balance: <strong>RWF {availableBalance.toLocaleString()}</strong>
					      </DialogDescription>
					    </DialogHeader>
					    <div className="space-y-4 py-2">
					      <div className="space-y-2">
					        <Label htmlFor="admin-withdraw-amount">Amount (RWF)</Label>
					        <Input
					          id="admin-withdraw-amount"
					          placeholder="Enter amount in RWF"
					          type="number"
					          min={1}
					          max={availableBalance}
					          value={withdrawAmount}
					          onChange={e => setWithdrawAmount(e.target.value)}
					        />
					      </div>
					      <div className="space-y-2">
					        <Label htmlFor="admin-withdraw-phone">Mobile Money Number</Label>
					        <Input
					          id="admin-withdraw-phone"
					          type="tel"
					          placeholder="07xxxxxxxx (MTN MoMo or Airtel)"
					          value={withdrawPhone}
					          onChange={e => setWithdrawPhone(e.target.value)}
					        />
					      </div>
					      {withdrawError && (
					        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
					          {withdrawError}
					        </p>
					      )}
					    </div>
					    <DialogFooter>
					      <Button
					        variant="outline"
					        disabled={isWithdrawing}
					        onClick={() => setShowWithdraw(false)}
					      >
					        Cancel
					      </Button>
					      <Button disabled={isWithdrawing} onClick={handleWithdraw}>
					        {isWithdrawing ? (
					          <>
					            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
					            Processing...
					          </>
					        ) : (
					          'Confirm Withdrawal'
					        )}
					      </Button>
					    </DialogFooter>
					  </DialogContent>
					</Dialog>
					</div>
				</div>
			</div>
		</DashboardLayout>
	);
}

const StatsCard = ({
	value,
	title,
	href,
	Icon,
}: {
	title: string;
	value: string;
	Icon: any;
	href?: string;
}) => {
	return (
		<Card className="flex flex-col items-center gap-y-4 py-6">
			<Icon className="w-6 h-6" />
			<CardDescription className="text-lg">{title}</CardDescription>
			<CardTitle>{value}</CardTitle>
			{href && (
				<Link href={href} className="text-primary">
					<p>View more &rarr;</p>
				</Link>
			)}
		</Card>
	);
};
