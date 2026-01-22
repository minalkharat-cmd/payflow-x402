// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title PayFlowOrchestrator
 * @dev Main orchestrator contract for autonomous x402 payment routing
 * Enables AI agents to discover services, execute payments, and verify delivery
 * Built for Cronos x402 Paytech Hackathon
 * 
 * Deployed at: 0x7860BCA657075Fe717e4f3583Ac369D7FA9d0C86 (Cronos Testnet)
 */
contract PayFlowOrchestrator is Ownable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    struct Agent {
        address agentAddress;
        string agentId;
        uint256 reputation;
        uint256 totalTransactions;
        bool isActive;
        uint256 registeredAt;
    }

    struct Service {
        address providerAddress;
        string serviceId;
        string name;
        string endpoint;
        uint256 pricePerCall;
        address paymentToken;
        bool isActive;
        uint256 reputation;
        uint256 totalCalls;
        uint256 registeredAt;
    }

    struct Payment {
        bytes32 paymentId;
        address agent;
        address provider;
        string serviceId;
        uint256 amount;
        address token;
        PaymentStatus status;
        uint256 createdAt;
        uint256 completedAt;
    }

    enum PaymentStatus { Pending, Executed, Confirmed, Disputed, Refunded }

    mapping(address => Agent) public agents;
    mapping(string => Service) public services;
    mapping(bytes32 => Payment) public payments;
    
    address[] public registeredAgents;
    string[] public registeredServices;
    
    uint256 public platformFee = 50; // 0.5% in basis points
    address public feeCollector;
    
    mapping(address => uint256) public providerBalances;
    mapping(address => mapping(address => uint256)) public providerTokenBalances;

    event AgentRegistered(address indexed agentAddress, string agentId);
    event ServiceRegistered(string indexed serviceId, address indexed provider, string name, uint256 price);
    event PaymentExecuted(bytes32 indexed paymentId, address indexed agent, string serviceId, uint256 amount);
    event ServiceDelivered(bytes32 indexed paymentId, string serviceId);
    event WithdrawalCompleted(address indexed provider, uint256 amount, address token);

    modifier onlyRegisteredAgent() {
        require(agents[msg.sender].isActive, "Not a registered agent");
        _;
    }

    constructor(address _feeCollector) Ownable(msg.sender) {
        require(_feeCollector != address(0), "Invalid fee collector");
        feeCollector = _feeCollector;
    }

    function registerAgent(string calldata agentId) external {
        require(!agents[msg.sender].isActive, "Agent already registered");
        require(bytes(agentId).length > 0, "Invalid agent ID");
        agents[msg.sender] = Agent(msg.sender, agentId, 100, 0, true, block.timestamp);
        registeredAgents.push(msg.sender);
        emit AgentRegistered(msg.sender, agentId);
    }

    function registerService(
        string calldata serviceId,
        string calldata name,
        string calldata endpoint,
        uint256 pricePerCall,
        address paymentToken
    ) external {
        require(bytes(serviceId).length > 0, "Invalid service ID");
        require(services[serviceId].providerAddress == address(0), "Service ID exists");
        services[serviceId] = Service(msg.sender, serviceId, name, endpoint, pricePerCall, paymentToken, true, 100, 0, block.timestamp);
        registeredServices.push(serviceId);
        emit ServiceRegistered(serviceId, msg.sender, name, pricePerCall);
    }

    function executePayment(string calldata serviceId) external payable nonReentrant whenNotPaused onlyRegisteredAgent {
        Service storage service = services[serviceId];
        require(service.isActive, "Service not active");
        require(service.paymentToken == address(0), "Use executeTokenPayment for ERC20");
        require(msg.value >= service.pricePerCall, "Insufficient payment");

        bytes32 paymentId = keccak256(abi.encodePacked(msg.sender, serviceId, block.timestamp, block.number));
        uint256 fee = (msg.value * platformFee) / 10000;
        uint256 providerAmount = msg.value - fee;

        payments[paymentId] = Payment(paymentId, msg.sender, service.providerAddress, serviceId, msg.value, address(0), PaymentStatus.Executed, block.timestamp, 0);
        providerBalances[service.providerAddress] += providerAmount;
        providerBalances[feeCollector] += fee;
        agents[msg.sender].totalTransactions++;
        service.totalCalls++;

        emit PaymentExecuted(paymentId, msg.sender, serviceId, msg.value);
    }

    function getAgentInfo(address agentAddress) external view returns (Agent memory) {
        return agents[agentAddress];
    }

    function getServiceInfo(string calldata serviceId) external view returns (Service memory) {
        return services[serviceId];
    }

    function getRegisteredAgentsCount() external view returns (uint256) {
        return registeredAgents.length;
    }

    function getRegisteredServicesCount() external view returns (uint256) {
        return registeredServices.length;
    }

    function withdrawNative() external nonReentrant {
        uint256 balance = providerBalances[msg.sender];
        require(balance > 0, "No balance");
        providerBalances[msg.sender] = 0;
        (bool success, ) = payable(msg.sender).call{value: balance}("");
        require(success, "Transfer failed");
        emit WithdrawalCompleted(msg.sender, balance, address(0));
    }

    receive() external payable {}
}
